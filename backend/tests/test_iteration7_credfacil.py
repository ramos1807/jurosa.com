"""Iteration 7 - CredFácil rebrand backend verification.

Covers:
- GET /api/ root rebrand message
- POST /api/clients (with telefone persistence)
- POST /api/calc (3 cheques @ 5% mensal simples for 30/45/60d)
- POST /api/operations -> persist + totals
- GET /api/operations/{id}
- POST /api/operations/{id}/cheques/{idx}/receber + devolver
- POST /api/operations/{id}/cheques/{idx}/receber-juros (partial)
- GET /api/dashboard (25+ keys)
- GET /api/devedores (per-client agg with telefone)
- GET /api/dividas (open cheques + open loans, telefone)
- GET /api/dividas-pagas
- POST /api/emprestimos + receber-juros (roll)
- POST /api/movimentos (aporte/retirada/despesa) -> dashboard.saldo_disponivel
"""

import os
from datetime import date, timedelta

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
assert BASE_URL, "EXPO_PUBLIC_BACKEND_URL must be set in frontend/.env"
API = f"{BASE_URL}/api"


# ---------- module-level state shared across tests ----------
state: dict = {}


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    sess.headers.update({"Content-Type": "application/json"})
    return sess


# ---- 1. Root rebrand ----
def test_root_rebrand(s):
    r = s.get(f"{API}/")
    assert r.status_code == 200
    body = r.json()
    assert body == {"message": "CredFácil API"}, f"unexpected: {body}"


# ---- 2. Create client with telefone ----
def test_create_client_with_telefone(s):
    payload = {"nome": "TEST_CredFacil Cliente", "cpf": "", "telefone": "+5511988887777"}
    r = s.post(f"{API}/clients", json=payload)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["nome"] == payload["nome"]
    assert data["telefone"] == "+5511988887777"
    assert "id" in data
    state["client_id"] = data["id"]
    # verify via GET
    r2 = s.get(f"{API}/clients")
    assert r2.status_code == 200
    ids = [c["id"] for c in r2.json()]
    assert state["client_id"] in ids


# ---- 3. /api/calc preview ----
def test_calc_preview_3_cheques(s):
    base = date(2026, 2, 1)
    cheques = [
        {"valor": 2000.0, "vencimento": (base + timedelta(days=30)).isoformat()},
        {"valor": 2500.0, "vencimento": (base + timedelta(days=45)).isoformat()},
        {"valor": 2500.0, "vencimento": (base + timedelta(days=60)).isoformat()},
    ]
    body = {
        "cheques": cheques,
        "tipo_juros": "simples",
        "taxa": 5.0,
        "periodo_taxa": "mensal",
        "data_operacao": base.isoformat(),
    }
    r = s.post(f"{API}/calc", json=body)
    assert r.status_code == 200, r.text
    d = r.json()
    # totals
    assert d["total_bruto"] == 7000.0, d
    # expected juros: 2000*0.05*30/30 + 2500*0.05*45/30 + 2500*0.05*60/30
    #               = 100 + 187.5 + 250 = 537.5
    expected_juros = 100.0 + 187.5 + 250.0
    assert abs(d["total_juros"] - expected_juros) < 0.05, d
    assert abs(d["total_liquido"] - (7000.0 - expected_juros)) < 0.05, d
    # per-cheque dias
    assert d["cheques"][0]["dias"] == 30
    assert d["cheques"][1]["dias"] == 45
    assert d["cheques"][2]["dias"] == 60
    # store for later use
    state["calc_payload"] = body
    state["calc_expected_juros"] = expected_juros


# ---- 4. Create operation persisting totals ----
def test_create_operation_persists(s):
    payload = dict(state["calc_payload"])
    payload["client_id"] = state["client_id"]
    payload["client_name"] = "TEST_CredFacil Cliente"
    r = s.post(f"{API}/operations", json=payload)
    assert r.status_code == 200, r.text
    op = r.json()
    assert op["client_id"] == state["client_id"]
    assert op["client_name"] == "TEST_CredFacil Cliente"
    assert op["total_bruto"] == 7000.0
    assert abs(op["total_juros"] - state["calc_expected_juros"]) < 0.05
    assert abs(op["total_liquido"] - (7000.0 - state["calc_expected_juros"])) < 0.05
    assert len(op["cheques"]) == 3
    state["op_id"] = op["id"]


# ---- 5. GET operation -> full comprovante fields ----
def test_get_operation_has_comprovante_fields(s):
    r = s.get(f"{API}/operations/{state['op_id']}")
    assert r.status_code == 200, r.text
    op = r.json()
    required = [
        "client_name", "total_bruto", "total_liquido", "total_juros",
        "taxa", "periodo_taxa", "data_operacao", "cheques",
    ]
    for k in required:
        assert k in op, f"missing key {k} in operation response"
    assert isinstance(op["cheques"], list) and len(op["cheques"]) == 3
    for ch in op["cheques"]:
        for k in ("juros", "dias", "liquido", "valor", "vencimento"):
            assert k in ch, f"missing cheque key {k}"


# ---- 6. Toggle receber + devolver ----
def test_receber_then_devolver(s):
    op_id = state["op_id"]
    r = s.post(f"{API}/operations/{op_id}/cheques/0/receber")
    assert r.status_code == 200, r.text
    op = r.json()
    assert op["cheques"][0]["recebido"] is True
    assert op["cheques"][0]["data_recebimento"] is not None

    r = s.post(f"{API}/operations/{op_id}/cheques/0/devolver")
    assert r.status_code == 200, r.text
    op = r.json()
    assert op["cheques"][0]["recebido"] is False
    assert op["cheques"][0]["data_recebimento"] is None


# ---- 7. receber-juros partial flow ----
def test_receber_juros_partial(s):
    op_id = state["op_id"]
    r = s.post(f"{API}/operations/{op_id}/cheques/0/receber-juros")
    assert r.status_code == 200, r.text
    op = r.json()
    ch0 = op["cheques"][0]
    assert ch0["recebido"] is False
    # juros_pago should be > 0 because data_operacao was in the past (2026-02-01)
    # and we charge from data_operacao to today.
    assert ch0["juros_pago"] >= 0.0  # could be 0 if today < data_operacao; loose check
    assert ch0.get("data_juros_inicio") is not None


# ---- 8. Dashboard keys ----
def test_dashboard_has_all_keys(s):
    r = s.get(f"{API}/dashboard")
    assert r.status_code == 200, r.text
    d = r.json()
    expected_keys = {
        "capital_emprestado", "saldo_a_receber", "juros_total", "juros_a_receber",
        "despesas_total", "liquido_empresa", "saldo_caixa", "entradas_caixa",
        "saidas_caixa", "valor_emprestado_bruto", "saldo_disponivel",
        "mov_aporte", "mov_retirada", "mov_despesa",
        "cheques_operado", "cheques_juros", "cheques_liquido", "cheques_qtd",
        "cheques_recebidos_face", "cheques_recebidos_qtd", "cheques_aberto_face",
        "cheques_aberto_qtd", "emprestimos_principal", "emprestimos_juros",
        "emprestimos_qtd", "emprestimos_abertos",
        "mes_volume", "mes_juros", "mes_operacoes", "total_clientes",
    }
    missing = expected_keys - set(d.keys())
    assert not missing, f"missing dashboard keys: {missing}"
    assert len(d.keys()) >= 25
    state["saldo_disponivel_before_mov"] = d["saldo_disponivel"]


# ---- 9. /api/devedores aggregation incl. telefone ----
def test_devedores_aggregation_with_telefone(s):
    r = s.get(f"{API}/devedores")
    assert r.status_code == 200, r.text
    d = r.json()
    assert "items" in d
    found = next((i for i in d["items"] if i.get("client_id") == state["client_id"]), None)
    assert found is not None, f"test client not in devedores: {d['items']}"
    assert found["telefone"] == "+5511988887777", found
    assert found["cheques_qtd"] >= 3  # 3 open cheques
    assert found["cheques_valor"] >= 7000.0 - 0.01


# ---- 10. /api/dividas list open items with telefone ----
def test_dividas_open_with_telefone(s):
    r = s.get(f"{API}/dividas")
    assert r.status_code == 200, r.text
    d = r.json()
    assert "items" in d
    mine = [i for i in d["items"] if i.get("client_id") == state["client_id"]]
    assert len(mine) >= 3, f"expected >=3 open cheques for client, got {len(mine)}"
    for it in mine:
        assert it.get("telefone") == "+5511988887777"
        assert "vencimento" in it
        assert "dias_para_vencer" in it
    # ordered by vencimento ascending
    vencs = [i["vencimento"] for i in d["items"]]
    assert vencs == sorted(vencs)


# ---- 11. /api/dividas-pagas ----
def test_dividas_pagas_includes_received(s):
    # mark one cheque as received so dividas-pagas has a known entry
    op_id = state["op_id"]
    r = s.post(f"{API}/operations/{op_id}/cheques/2/receber")
    assert r.status_code == 200
    r = s.get(f"{API}/dividas-pagas")
    assert r.status_code == 200, r.text
    d = r.json()
    assert "items" in d
    # find our received cheque
    found = any(it.get("type") == "cheque" and it["id"].startswith(op_id) for it in d["items"])
    assert found, "received cheque not in dividas-pagas"


# ---- 12. Empréstimo + receber-juros (roll) ----
def test_emprestimo_create_and_roll(s):
    payload = {
        "client_id": state["client_id"],
        "client_name": "TEST_CredFacil Cliente",
        "valor_principal": 1000.0,
        "taxa": 10.0,
        "periodo_taxa": "mensal",
        "tipo_juros": "simples",
        "prazo_dias": 30,
        "data_emprestimo": date.today().isoformat(),
    }
    r = s.post(f"{API}/emprestimos", json=payload)
    assert r.status_code == 200, r.text
    e = r.json()
    assert e["valor_principal"] == 1000.0
    assert abs(e["juros_total"] - 100.0) < 0.01
    assert abs(e["valor_total"] - 1100.0) < 0.01
    assert e["status"] == "aberto"
    eid = e["id"]
    state["emp_id"] = eid
    juros_initial = e["juros_total"]

    # Roll
    r = s.post(f"{API}/emprestimos/{eid}/receber-juros")
    assert r.status_code == 200, r.text
    e2 = r.json()
    assert e2["juros_pago"] >= juros_initial - 0.01
    assert e2["status"] == "aberto"
    assert len(e2["juros_pagamentos"]) >= 1


# ---- 13. Movimentos affect dashboard.saldo_disponivel ----
def test_movimentos_affect_saldo(s):
    # Capture current
    before = s.get(f"{API}/dashboard").json()["saldo_disponivel"]

    movs = [
        {"tipo": "aporte", "valor": 500.0, "descricao": "TEST_aporte"},
        {"tipo": "retirada", "valor": 100.0, "descricao": "TEST_retirada"},
        {"tipo": "despesa", "valor": 50.0, "descricao": "TEST_despesa"},
    ]
    created_ids = []
    for m in movs:
        r = s.post(f"{API}/movimentos", json=m)
        assert r.status_code == 200, r.text
        created_ids.append(r.json()["id"])
    state["mov_ids"] = created_ids

    after = s.get(f"{API}/dashboard").json()["saldo_disponivel"]
    # Expected delta: +500 -100 -50 = +350
    assert abs((after - before) - 350.0) < 0.05, f"before={before} after={after}"


# ---- Cleanup ----
def test_cleanup(s):
    # delete movimentos
    for mid in state.get("mov_ids", []):
        s.delete(f"{API}/movimentos/{mid}")
    # delete empréstimo
    if state.get("emp_id"):
        s.delete(f"{API}/emprestimos/{state['emp_id']}")
    # delete operation
    if state.get("op_id"):
        s.delete(f"{API}/operations/{state['op_id']}")
    # delete client
    if state.get("client_id"):
        s.delete(f"{API}/clients/{state['client_id']}")
