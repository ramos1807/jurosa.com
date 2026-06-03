"""Iteration 5: /api/devedores must enrich items with `telefone`
pulled from the clients collection by client_id.
"""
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


# Endpoint reachability + no _id leak
def test_devedores_no_id_leak():
    r = _get("/devedores")
    assert r.status_code == 200, r.text
    assert '"_id"' not in r.text


class TestDevedoresTelefone:
    """Create client with phone, open cheque + open emprestimo;
    verify /devedores items[*].telefone equals the saved phone."""

    client_id = None
    op_id = None
    emp_id = None
    client_name = "TEST_TEL_IT5"
    telefone = "(11) 99999-1234"

    def test_01_create_client_with_phone(self):
        r = _post(
            "/clients",
            {"nome": self.client_name, "cpf": "", "telefone": self.telefone},
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["telefone"] == self.telefone
        TestDevedoresTelefone.client_id = body["id"]

    def test_02_create_open_cheque(self):
        venc = (date.today() + timedelta(days=30)).isoformat()
        r = _post(
            "/operations",
            {
                "client_id": TestDevedoresTelefone.client_id,
                "client_name": self.client_name,
                "cheques": [{"valor": 1000.0, "vencimento": venc}],
                "tipo_juros": "simples",
                "taxa": 5.0,
                "periodo_taxa": "mensal",
                "data_operacao": date.today().isoformat(),
            },
        )
        assert r.status_code == 200, r.text
        TestDevedoresTelefone.op_id = r.json()["id"]

    def test_03_create_open_emprestimo(self):
        r = _post(
            "/emprestimos",
            {
                "client_id": TestDevedoresTelefone.client_id,
                "client_name": self.client_name,
                "valor_principal": 2000.0,
                "taxa": 5.0,
                "periodo_taxa": "mensal",
                "tipo_juros": "simples",
                "prazo_dias": 30,
                "data_emprestimo": date.today().isoformat(),
            },
        )
        assert r.status_code == 200, r.text
        TestDevedoresTelefone.emp_id = r.json()["id"]

    def test_04_devedores_item_has_telefone(self):
        r = _get("/devedores")
        assert r.status_code == 200
        data = r.json()
        item = next(
            (x for x in data["items"] if x["client_id"] == TestDevedoresTelefone.client_id),
            None,
        )
        assert item is not None, "client not in devedores items"
        assert "telefone" in item, "telefone field missing on items"
        assert item["telefone"] == self.telefone, (
            f"expected {self.telefone!r} got {item.get('telefone')!r}"
        )
        # Also ensure aggregation present
        assert item["cheques_qtd"] == 1
        assert item["emp_qtd"] == 1

    def test_05_cleanup(self):
        if TestDevedoresTelefone.op_id:
            _delete(f"/operations/{TestDevedoresTelefone.op_id}")
        if TestDevedoresTelefone.emp_id:
            _delete(f"/emprestimos/{TestDevedoresTelefone.emp_id}")
        if TestDevedoresTelefone.client_id:
            _delete(f"/clients/{TestDevedoresTelefone.client_id}")
