"""Iteration 4: /api/devedores aggregation tests."""
import os
import requests
from datetime import date, timedelta

BASE_URL = (
    os.environ.get("EXPO_BACKEND_URL")
    or os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or "https://mobile-forge-381.preview.emergentagent.com"
).rstrip("/")


def _post(path, payload):
    return requests.post(f"{BASE_URL}/api{path}", json=payload, timeout=20)


def _get(path):
    return requests.get(f"{BASE_URL}/api{path}", timeout=20)


def _delete(path):
    return requests.delete(f"{BASE_URL}/api{path}", timeout=20)


# Endpoint reachability
def test_devedores_endpoint_reachable():
    r = _get("/devedores")
    assert r.status_code == 200, r.text
    data = r.json()
    assert "total_devedores" in data
    assert "qtd_clientes" in data
    assert "items" in data
    assert isinstance(data["items"], list)


# Confirm no _id leak in payload
def test_devedores_no_mongo_id_leak():
    r = _get("/devedores")
    assert r.status_code == 200
    text = r.text
    assert '"_id"' not in text, "MongoDB _id should not leak in /devedores"


# Full aggregation flow: create cheque + emprestimo for same client => total=20500
class TestDevedoresAggregation:
    client_id = None
    op_id = None
    emp_id = None
    client_name = "TEST_DEVEDOR_IT4"

    def test_01_create_client(self):
        r = _post("/clients", {"nome": self.client_name})
        assert r.status_code == 200, r.text
        TestDevedoresAggregation.client_id = r.json()["id"]

    def test_02_create_operation_cheque_10000(self):
        venc = (date.today() + timedelta(days=30)).isoformat()
        payload = {
            "client_id": TestDevedoresAggregation.client_id,
            "client_name": self.client_name,
            "cheques": [{"valor": 10000.0, "vencimento": venc}],
            "tipo_juros": "simples",
            "taxa": 5.0,
            "periodo_taxa": "mensal",
            "data_operacao": date.today().isoformat(),
        }
        r = _post("/operations", payload)
        assert r.status_code == 200, r.text
        body = r.json()
        TestDevedoresAggregation.op_id = body["id"]
        # cheque face 10000
        assert body["cheques"][0]["valor"] == 10000.0

    def test_03_create_emprestimo_10000(self):
        payload = {
            "client_id": TestDevedoresAggregation.client_id,
            "client_name": self.client_name,
            "valor_principal": 10000.0,
            "taxa": 5.0,
            "periodo_taxa": "mensal",
            "tipo_juros": "simples",
            "prazo_dias": 30,
            "data_emprestimo": date.today().isoformat(),
        }
        r = _post("/emprestimos", payload)
        assert r.status_code == 200, r.text
        body = r.json()
        TestDevedoresAggregation.emp_id = body["id"]
        assert body["juros_total"] == 500.0
        assert body["valor_total"] == 10500.0

    def test_04_devedores_shows_aggregate(self):
        r = _get("/devedores")
        assert r.status_code == 200
        data = r.json()
        # locate our client
        item = next(
            (x for x in data["items"] if x["client_id"] == TestDevedoresAggregation.client_id),
            None,
        )
        assert item is not None, f"Client missing in items: {data['items']}"
        assert item["cheques_qtd"] == 1
        assert item["cheques_valor"] == 10000.0
        assert item["emp_qtd"] == 1
        assert item["emp_valor"] == 10500.0
        assert item["total"] == 20500.0

    def test_05_items_sorted_by_total_desc(self):
        r = _get("/devedores")
        items = r.json()["items"]
        totals = [i["total"] for i in items]
        assert totals == sorted(totals, reverse=True)

    def test_06_receber_cheque_and_quitar_emprestimo(self):
        # Receber cheque (index 0)
        r1 = _post(f"/operations/{TestDevedoresAggregation.op_id}/cheques/0/receber", {})
        assert r1.status_code == 200, r1.text
        # Quitar emprestimo
        r2 = _post(f"/emprestimos/{TestDevedoresAggregation.emp_id}/quitar", {})
        assert r2.status_code == 200, r2.text
        assert r2.json()["status"] == "quitado"

    def test_07_devedores_excludes_recebido_and_quitado(self):
        r = _get("/devedores")
        data = r.json()
        item = next(
            (x for x in data["items"] if x["client_id"] == TestDevedoresAggregation.client_id),
            None,
        )
        assert item is None, f"Client should not appear after receber+quitar: {item}"

    def test_08_cleanup(self):
        if TestDevedoresAggregation.op_id:
            _delete(f"/operations/{TestDevedoresAggregation.op_id}")
        if TestDevedoresAggregation.emp_id:
            _delete(f"/emprestimos/{TestDevedoresAggregation.emp_id}")
        if TestDevedoresAggregation.client_id:
            _delete(f"/clients/{TestDevedoresAggregation.client_id}")
