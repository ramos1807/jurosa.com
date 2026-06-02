"""Iteration 2 tests: Empréstimos CRUD + reworked Dashboard + Operation 'despesa'."""
import os
import pytest
import requests
from datetime import date, timedelta

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL") or os.environ.get("EXPO_BACKEND_URL")
if not BASE_URL:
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


# ----- Empréstimo calc -----
def test_emp_calc_simples_mensal_30d(s):
    r = s.post(f"{API}/emprestimos/calc", json={
        "valor_principal": 10000, "taxa": 5, "periodo_taxa": "mensal",
        "tipo_juros": "simples", "prazo_dias": 30, "data_emprestimo": "2026-01-15",
    })
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["juros_total"] == pytest.approx(500.0, abs=0.01)
    assert d["valor_total"] == pytest.approx(10500.0, abs=0.01)
    assert d["data_vencimento"] == "2026-02-14"  # 15 jan + 30d
    assert d["prazo_dias"] == 30
    assert "_id" not in d


def test_emp_calc_composto_30d_equals_simples(s):
    r = s.post(f"{API}/emprestimos/calc", json={
        "valor_principal": 10000, "taxa": 5, "periodo_taxa": "mensal",
        "tipo_juros": "composto", "prazo_dias": 30,
    })
    assert r.status_code == 200
    # compounding over exactly 1 month = same as simples
    assert r.json()["juros_total"] == pytest.approx(500.0, abs=0.01)


def test_emp_calc_composto_60d_greater_than_simples(s):
    rs = s.post(f"{API}/emprestimos/calc", json={
        "valor_principal": 10000, "taxa": 5, "periodo_taxa": "mensal",
        "tipo_juros": "simples", "prazo_dias": 60,
    }).json()
    rc = s.post(f"{API}/emprestimos/calc", json={
        "valor_principal": 10000, "taxa": 5, "periodo_taxa": "mensal",
        "tipo_juros": "composto", "prazo_dias": 60,
    }).json()
    assert rs["juros_total"] == pytest.approx(1000.0, abs=0.01)
    # composto: 10000*((1.05)^2 - 1) = 1025
    assert rc["juros_total"] == pytest.approx(1025.0, abs=0.01)
    assert rc["juros_total"] > rs["juros_total"]


# ----- Empréstimo CRUD + lifecycle -----
class TestEmprestimoLifecycle:
    emp_id = None

    def test_create(self, s):
        r = s.post(f"{API}/emprestimos", json={
            "client_name": "TEST_EmpCliente",
            "valor_principal": 10000,
            "taxa": 5,
            "periodo_taxa": "mensal",
            "tipo_juros": "simples",
            "prazo_dias": 30,
            "data_emprestimo": "2026-01-15",
            "despesa": 50,
            "observacoes": "TEST",
        })
        assert r.status_code == 200, r.text
        d = r.json()
        assert "_id" not in d
        assert d["status"] == "aberto"
        assert d["data_quitacao"] is None
        assert d["valor_principal"] == 10000
        assert d["juros_total"] == pytest.approx(500.0, abs=0.01)
        assert d["valor_total"] == pytest.approx(10500.0, abs=0.01)
        assert d["data_vencimento"] == "2026-02-14"
        assert d["despesa"] == 50
        TestEmprestimoLifecycle.emp_id = d["id"]

    def test_list_and_get(self, s):
        r = s.get(f"{API}/emprestimos")
        assert r.status_code == 200
        lst = r.json()
        for e in lst:
            assert "_id" not in e
        assert any(e["id"] == TestEmprestimoLifecycle.emp_id for e in lst)
        r2 = s.get(f"{API}/emprestimos/{TestEmprestimoLifecycle.emp_id}")
        assert r2.status_code == 200
        assert r2.json()["id"] == TestEmprestimoLifecycle.emp_id

    def test_quitar(self, s):
        r = s.post(f"{API}/emprestimos/{TestEmprestimoLifecycle.emp_id}/quitar")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["status"] == "quitado"
        assert d["data_quitacao"] is not None
        # verify persisted via GET
        g = s.get(f"{API}/emprestimos/{TestEmprestimoLifecycle.emp_id}").json()
        assert g["status"] == "quitado"

    def test_reabrir(self, s):
        r = s.post(f"{API}/emprestimos/{TestEmprestimoLifecycle.emp_id}/reabrir")
        assert r.status_code == 200
        d = r.json()
        assert d["status"] == "aberto"
        assert d["data_quitacao"] is None

    def test_delete(self, s):
        r = s.delete(f"{API}/emprestimos/{TestEmprestimoLifecycle.emp_id}")
        assert r.status_code == 200
        r2 = s.get(f"{API}/emprestimos/{TestEmprestimoLifecycle.emp_id}")
        assert r2.status_code == 404


def test_quitar_not_found(s):
    r = s.post(f"{API}/emprestimos/nonexistent-id-xyz/quitar")
    assert r.status_code == 404


# ----- Dashboard new shape -----
def test_dashboard_new_fields_shape(s):
    r = s.get(f"{API}/dashboard")
    assert r.status_code == 200
    d = r.json()
    assert "_id" not in d
    for k in [
        "capital_emprestado", "saldo_a_receber", "juros_total", "juros_a_receber",
        "despesas_total", "liquido_empresa",
        "cheques_operado", "cheques_juros", "cheques_liquido", "cheques_qtd",
        "emprestimos_principal", "emprestimos_juros", "emprestimos_qtd", "emprestimos_abertos",
        "mes_volume", "mes_juros", "mes_operacoes", "total_clientes",
    ]:
        assert k in d, f"missing key {k}"


# ----- Operations 'despesa' + dashboard math integration -----
class TestDashboardMath:
    """Create one op + one emp, verify aggregates."""
    op_id = None
    emp_id = None
    baseline = None

    def test_capture_baseline(self, s):
        TestDashboardMath.baseline = s.get(f"{API}/dashboard").json()

    def test_create_op_with_despesa(self, s):
        body = {
            "client_name": "TEST_DashOp",
            "cheques": [
                {"valor": 1000, "vencimento": "2026-04-15", "numero": "X1", "banco": "Itau"},
            ],
            "tipo_juros": "simples",
            "taxa": 5.0,
            "periodo_taxa": "mensal",
            "data_operacao": "2026-02-15",
            "despesa": 25.5,
        }
        r = s.post(f"{API}/operations", json=body)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["despesa"] == 25.5
        assert d["total_bruto"] == 1000
        # juros ~98.33 → liquido ~901.67
        assert d["total_liquido"] == pytest.approx(901.67, abs=0.05)
        TestDashboardMath.op_id = d["id"]

    def test_create_emp_aberto(self, s):
        r = s.post(f"{API}/emprestimos", json={
            "client_name": "TEST_DashEmp",
            "valor_principal": 10000,
            "taxa": 5,
            "periodo_taxa": "mensal",
            "tipo_juros": "simples",
            "prazo_dias": 30,
            "data_emprestimo": "2026-01-15",
            "despesa": 10,
        })
        assert r.status_code == 200
        TestDashboardMath.emp_id = r.json()["id"]

    def test_dashboard_math(self, s):
        b = TestDashboardMath.baseline
        d = s.get(f"{API}/dashboard").json()

        # deltas
        d_cap = round(d["capital_emprestado"] - b["capital_emprestado"], 2)
        # capital_emprestado delta = op.total_liquido (~901.67) + emp.principal (10000)
        assert d_cap == pytest.approx(901.67 + 10000, abs=0.05)

        # juros_total delta: only op juros counted (emp is aberto)
        d_juros = round(d["juros_total"] - b["juros_total"], 2)
        assert d_juros == pytest.approx(98.33, abs=0.05)

        # juros_a_receber delta: emp aberto juros = 500
        d_jar = round(d["juros_a_receber"] - b["juros_a_receber"], 2)
        assert d_jar == pytest.approx(500.0, abs=0.05)

        # despesas_total delta: 25.5 + 10
        d_desp = round(d["despesas_total"] - b["despesas_total"], 2)
        assert d_desp == pytest.approx(35.5, abs=0.01)

        # liquido_empresa = juros_total - despesas_total
        assert d["liquido_empresa"] == pytest.approx(d["juros_total"] - d["despesas_total"], abs=0.01)

        # saldo_a_receber delta: cheque bruto (1000) + emp aberto principal (10000) + emp aberto juros (500)
        d_sar = round(d["saldo_a_receber"] - b["saldo_a_receber"], 2)
        assert d_sar == pytest.approx(1000 + 10000 + 500, abs=0.05)

    def test_quitar_moves_juros_to_realized(self, s):
        before = s.get(f"{API}/dashboard").json()
        r = s.post(f"{API}/emprestimos/{TestDashboardMath.emp_id}/quitar")
        assert r.status_code == 200
        after = s.get(f"{API}/dashboard").json()
        # juros_a_receber should drop by 500, juros_total should rise by 500
        assert round(before["juros_a_receber"] - after["juros_a_receber"], 2) == pytest.approx(500.0, abs=0.05)
        assert round(after["juros_total"] - before["juros_total"], 2) == pytest.approx(500.0, abs=0.05)

    def test_cleanup(self, s):
        s.delete(f"{API}/operations/{TestDashboardMath.op_id}")
        s.delete(f"{API}/emprestimos/{TestDashboardMath.emp_id}")
