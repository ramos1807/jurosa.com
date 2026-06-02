"""Integration tests for JUROS — Troca de Cheques backend."""
import os
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL") or os.environ.get("EXPO_BACKEND_URL")
if not BASE_URL:
    # Read from frontend .env as fallback
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().strip('"')
BASE_URL = BASE_URL.rstrip("/")
API = f"{BASE_URL}/api"


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    sess.headers.update({"Content-Type": "application/json"})
    return sess


# ----- Health -----
def test_root_health(s):
    r = s.get(f"{API}/")
    assert r.status_code == 200
    assert "message" in r.json()


# ----- Calc preview: simple monthly -----
def test_calc_simple_monthly(s):
    body = {
        "cheques": [{"valor": 1000, "vencimento": "2026-04-15"}],
        "tipo_juros": "simples",
        "taxa": 5.0,
        "periodo_taxa": "mensal",
        "data_operacao": "2026-02-15",
    }
    r = s.post(f"{API}/calc", json=body)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["cheques"][0]["dias"] == 59
    assert d["cheques"][0]["juros"] == pytest.approx(98.33, abs=0.02)
    assert d["cheques"][0]["liquido"] == pytest.approx(901.67, abs=0.02)
    assert d["total_bruto"] == 1000
    assert "_id" not in d


def test_calc_compound_monthly_differs(s):
    body = {
        "cheques": [{"valor": 1000, "vencimento": "2026-04-15"}],
        "tipo_juros": "composto",
        "taxa": 5.0,
        "periodo_taxa": "mensal",
        "data_operacao": "2026-02-15",
    }
    r = s.post(f"{API}/calc", json=body)
    assert r.status_code == 200
    d = r.json()
    # composto should differ from 98.33 (typically ~100.40)
    assert d["cheques"][0]["dias"] == 59
    juros = d["cheques"][0]["juros"]
    assert juros != pytest.approx(98.33, abs=0.5)
    assert 95 < juros < 110


def test_calc_daily_simple(s):
    # 0.2% diaria over 30 days simples = 6%
    body = {
        "cheques": [{"valor": 1000, "vencimento": "2026-03-17"}],
        "tipo_juros": "simples",
        "taxa": 0.2,
        "periodo_taxa": "diaria",
        "data_operacao": "2026-02-15",
    }
    r = s.post(f"{API}/calc", json=body)
    assert r.status_code == 200
    d = r.json()
    assert d["cheques"][0]["dias"] == 30
    assert d["cheques"][0]["juros"] == pytest.approx(60.00, abs=0.01)


# ----- Clients CRUD -----
class TestClients:
    created_id = None

    def test_create_client(self, s):
        r = s.post(f"{API}/clients", json={"nome": "TEST_Cliente", "cpf": "123.456.789-00", "telefone": "(11) 99999-9999"})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["nome"] == "TEST_Cliente"
        assert "id" in d
        assert "_id" not in d
        TestClients.created_id = d["id"]

    def test_list_clients(self, s):
        r = s.get(f"{API}/clients")
        assert r.status_code == 200
        lst = r.json()
        assert isinstance(lst, list)
        ids = [c["id"] for c in lst]
        assert TestClients.created_id in ids
        for c in lst:
            assert "_id" not in c

    def test_delete_client(self, s):
        cid = TestClients.created_id
        assert cid
        r = s.delete(f"{API}/clients/{cid}")
        assert r.status_code == 200
        r2 = s.delete(f"{API}/clients/{cid}")
        assert r2.status_code == 404


# ----- Operations -----
class TestOperations:
    op_id = None

    def test_create_operation_two_cheques(self, s):
        body = {
            "client_name": "TEST_OpCliente",
            "cheques": [
                {"valor": 1000, "vencimento": "2026-04-15", "numero": "001", "banco": "Itau"},
                {"valor": 2000, "vencimento": "2026-05-15", "numero": "002", "banco": "BB"},
            ],
            "tipo_juros": "simples",
            "taxa": 5.0,
            "periodo_taxa": "mensal",
            "data_operacao": "2026-02-15",
        }
        r = s.post(f"{API}/operations", json=body)
        assert r.status_code == 200, r.text
        d = r.json()
        assert "_id" not in d
        assert d["total_bruto"] == 3000
        assert d["cheques"][0]["dias"] == 59
        assert d["cheques"][1]["dias"] == 89
        # Verify totals math: juros1 ~ 98.33; juros2 = 2000*0.05*89/30 ~ 296.67
        assert d["cheques"][0]["juros"] == pytest.approx(98.33, abs=0.02)
        assert d["cheques"][1]["juros"] == pytest.approx(296.67, abs=0.05)
        assert d["total_juros"] == pytest.approx(98.33 + 296.67, abs=0.05)
        assert d["total_liquido"] == pytest.approx(d["total_bruto"] - d["total_juros"], abs=0.05)
        # weighted average days = (1000*59 + 2000*89)/3000 = 79.0
        assert d["dias_medio"] == pytest.approx(79.0, abs=0.1)
        TestOperations.op_id = d["id"]

    def test_list_and_get_operation(self, s):
        r = s.get(f"{API}/operations")
        assert r.status_code == 200
        ops = r.json()
        for o in ops:
            assert "_id" not in o
        assert any(o["id"] == TestOperations.op_id for o in ops)
        r2 = s.get(f"{API}/operations/{TestOperations.op_id}")
        assert r2.status_code == 200
        assert r2.json()["id"] == TestOperations.op_id

    def test_dashboard_reflects(self, s):
        r = s.get(f"{API}/dashboard")
        assert r.status_code == 200
        d = r.json()
        assert "_id" not in d
        # iteration 2 reshape: cheques_qtd / cheques_operado
        assert d["cheques_qtd"] >= 1
        assert d["cheques_operado"] >= 3000

    def test_delete_operation(self, s):
        r = s.delete(f"{API}/operations/{TestOperations.op_id}")
        assert r.status_code == 200
        r2 = s.get(f"{API}/operations/{TestOperations.op_id}")
        assert r2.status_code == 404
