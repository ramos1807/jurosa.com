"""Iteration 3 tests: per-cheque recebido endpoints + dashboard saldo_caixa math."""
import os
import pytest
import requests
from datetime import datetime, timezone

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


# Use a fixed data_operacao such that prazo == 30 days -> juros simples 5% => 50
TODAY = datetime.now(timezone.utc).date().isoformat()


@pytest.fixture(scope="module")
def state(s):
    """Holds shared ids/baselines for the iteration-3 flow."""
    # Capture baseline dashboard BEFORE creating anything
    base = s.get(f"{API}/dashboard").json()
    return {"base": base, "op_id": None, "emp_id": None}


# ---------- Cheque model defaults ----------
def test_create_op_returns_recebido_false_and_no_id_leak(s, state):
    # 1000 valor, vencimento = today + 30d so juros simples 5% = 50, liquido = 950
    venc = (datetime.now(timezone.utc).date()).fromordinal(
        datetime.now(timezone.utc).date().toordinal() + 30
    ).isoformat()
    body = {
        "client_name": "TEST_IT3",
        "cheques": [{"valor": 1000, "vencimento": venc, "numero": "T3", "banco": "X"}],
        "tipo_juros": "simples",
        "taxa": 5.0,
        "periodo_taxa": "mensal",
        "data_operacao": TODAY,
    }
    r = s.post(f"{API}/operations", json=body)
    assert r.status_code == 200, r.text
    d = r.json()
    assert "_id" not in d
    assert len(d["cheques"]) == 1
    ch = d["cheques"][0]
    assert ch["recebido"] is False
    assert ch["data_recebimento"] is None
    assert ch["dias"] == 30
    assert ch["juros"] == pytest.approx(50.0, abs=0.01)
    assert ch["liquido"] == pytest.approx(950.0, abs=0.01)
    state["op_id"] = d["id"]


# ---------- Dashboard math BEFORE recebido ----------
def test_dashboard_before_receber(s, state):
    base = state["base"]
    d = s.get(f"{API}/dashboard").json()
    assert "_id" not in d
    # new fields exist
    for k in [
        "saldo_caixa", "entradas_caixa", "saidas_caixa",
        "cheques_recebidos_face", "cheques_recebidos_qtd",
        "cheques_aberto_face", "cheques_aberto_qtd",
    ]:
        assert k in d, f"missing dashboard field {k}"

    # Deltas vs baseline
    d_entradas = round(d["entradas_caixa"] - base["entradas_caixa"], 2)
    d_saidas = round(d["saidas_caixa"] - base["saidas_caixa"], 2)
    d_saldo = round(d["saldo_caixa"] - base["saldo_caixa"], 2)
    d_aberto_face = round(d["cheques_aberto_face"] - base["cheques_aberto_face"], 2)
    d_aberto_qtd = d["cheques_aberto_qtd"] - base["cheques_aberto_qtd"]
    d_receber = round(d["saldo_a_receber"] - base["saldo_a_receber"], 2)

    assert d_entradas == pytest.approx(0.0, abs=0.01)
    assert d_saidas == pytest.approx(950.0, abs=0.01)
    assert d_saldo == pytest.approx(-950.0, abs=0.01)
    assert d_aberto_face == pytest.approx(1000.0, abs=0.01)
    assert d_aberto_qtd == 1
    # saldo_a_receber must use cheques_aberto_face (1000), not total_bruto only
    assert d_receber == pytest.approx(1000.0, abs=0.01)


# ---------- 404 paths ----------
def test_receber_404_op(s):
    r = s.post(f"{API}/operations/does-not-exist/cheques/0/receber")
    assert r.status_code == 404


def test_receber_404_idx_oob(s, state):
    r = s.post(f"{API}/operations/{state['op_id']}/cheques/5/receber")
    assert r.status_code == 404


def test_devolver_404_op(s):
    r = s.post(f"{API}/operations/does-not-exist/cheques/0/devolver")
    assert r.status_code == 404


def test_devolver_404_idx_neg(s, state):
    r = s.post(f"{API}/operations/{state['op_id']}/cheques/-1/devolver")
    # FastAPI parses int negative idx; our handler treats idx<0 as 404
    assert r.status_code == 404


# ---------- Receber cheque ----------
def test_receber_cheque(s, state):
    op_id = state["op_id"]
    r = s.post(f"{API}/operations/{op_id}/cheques/0/receber")
    assert r.status_code == 200, r.text
    op = r.json()
    assert "_id" not in op
    ch = op["cheques"][0]
    assert ch["recebido"] is True
    assert ch["data_recebimento"] == TODAY


def test_dashboard_after_receber(s, state):
    base = state["base"]
    d = s.get(f"{API}/dashboard").json()
    d_entradas = round(d["entradas_caixa"] - base["entradas_caixa"], 2)
    d_saidas = round(d["saidas_caixa"] - base["saidas_caixa"], 2)
    d_saldo = round(d["saldo_caixa"] - base["saldo_caixa"], 2)
    d_recebidos_face = round(d["cheques_recebidos_face"] - base["cheques_recebidos_face"], 2)
    d_aberto_face = round(d["cheques_aberto_face"] - base["cheques_aberto_face"], 2)
    d_recebidos_qtd = d["cheques_recebidos_qtd"] - base["cheques_recebidos_qtd"]
    d_receber = round(d["saldo_a_receber"] - base["saldo_a_receber"], 2)

    assert d_entradas == pytest.approx(1000.0, abs=0.01)
    assert d_saidas == pytest.approx(950.0, abs=0.01)
    assert d_saldo == pytest.approx(50.0, abs=0.01)
    assert d_recebidos_face == pytest.approx(1000.0, abs=0.01)
    assert d_aberto_face == pytest.approx(0.0, abs=0.01)
    assert d_recebidos_qtd == 1
    # saldo_a_receber should DROP back to baseline (cheque no longer "a receber")
    assert d_receber == pytest.approx(0.0, abs=0.01)


# ---------- Devolver cheque (revert) ----------
def test_devolver_cheque(s, state):
    op_id = state["op_id"]
    r = s.post(f"{API}/operations/{op_id}/cheques/0/devolver")
    assert r.status_code == 200, r.text
    op = r.json()
    ch = op["cheques"][0]
    assert ch["recebido"] is False
    assert ch["data_recebimento"] is None


# ---------- Emprestimo quitar feeds entradas_caixa ----------
def test_quitar_emprestimo_feeds_entradas(s, state):
    base_after_devolver = s.get(f"{API}/dashboard").json()
    body = {
        "client_name": "TEST_IT3_EMP",
        "valor_principal": 1000,
        "taxa": 5.0,
        "periodo_taxa": "mensal",
        "tipo_juros": "simples",
        "data_emprestimo": TODAY,
        "prazo_dias": 30,
        "despesa": 0,
    }
    r = s.post(f"{API}/emprestimos", json=body)
    assert r.status_code == 200, r.text
    emp = r.json()
    assert emp["valor_total"] == pytest.approx(1050.0, abs=0.01)
    state["emp_id"] = emp["id"]

    # After creating emp (aberto): entradas unchanged, saidas += 1000
    d1 = s.get(f"{API}/dashboard").json()
    assert round(d1["entradas_caixa"] - base_after_devolver["entradas_caixa"], 2) == 0
    assert round(d1["saidas_caixa"] - base_after_devolver["saidas_caixa"], 2) == pytest.approx(1000.0, abs=0.01)

    # Quitar -> entradas += 1050
    rq = s.post(f"{API}/emprestimos/{emp['id']}/quitar")
    assert rq.status_code == 200
    d2 = s.get(f"{API}/dashboard").json()
    assert round(d2["entradas_caixa"] - d1["entradas_caixa"], 2) == pytest.approx(1050.0, abs=0.01)


# ---------- Cleanup ----------
def test_cleanup(s, state):
    if state.get("op_id"):
        s.delete(f"{API}/operations/{state['op_id']}")
    if state.get("emp_id"):
        s.delete(f"{API}/emprestimos/{state['emp_id']}")
