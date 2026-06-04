"""Iteration 9 — End-to-end smoke test post multi-tenant + free-mode refactor.

Tests cover:
A) Auth & multi-tenant isolation (login, /auth/me, 401 unauth, cross-tenant leaks)
B) Core business endpoints (calc/operations/cheques/emprestimos/movimentos)
C) Dashboard & aggregations (dashboard, devedores, dividas, dividas-pagas)
D) Free mode (BILLING_ENABLED=false → no 402s, plan owner)
E) Regression — Pydantic serialization + auth across endpoints

Pre-existing test credentials (per main agent):
- adriano@credfacil.com / senha123   (owner / admin)
- joao@teste.com / senha123          (regular)
- adriano already has Cliente_AAA; joao already has Cliente_BBB
"""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ["EXPO_BACKEND_URL"].rstrip("/") if os.environ.get("EXPO_BACKEND_URL") \
    else "https://mobile-forge-381.preview.emergentagent.com"

ADRIANO = {"email": "adriano@credfacil.com", "password": "senha123"}
JOAO = {"email": "joao@teste.com", "password": "senha123"}


# ---------- Fixtures ----------
@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


def _login(session, creds):
    r = session.post(f"{BASE_URL}/api/auth/login", json=creds, timeout=20)
    assert r.status_code == 200, f"Login failed for {creds['email']}: {r.status_code} {r.text}"
    j = r.json()
    assert "access_token" in j and "user" in j
    return j


@pytest.fixture(scope="module")
def adriano_login(session):
    return _login(session, ADRIANO)


@pytest.fixture(scope="module")
def joao_login(session):
    return _login(session, JOAO)


@pytest.fixture(scope="module")
def adr_h(adriano_login):
    return {
        "Authorization": f"Bearer {adriano_login['access_token']}",
        "Content-Type": "application/json",
    }


@pytest.fixture(scope="module")
def joao_h(joao_login):
    return {
        "Authorization": f"Bearer {joao_login['access_token']}",
        "Content-Type": "application/json",
    }


# ============ A) Auth & Multi-tenant ============
class TestAuth:
    def test_login_adriano_returns_owner(self, adriano_login):
        u = adriano_login["user"]
        assert u["email"] == ADRIANO["email"]
        assert u["is_admin"] is True, f"expected is_admin True, got {u}"
        assert u["plan_status"] == "owner", f"expected plan_status owner, got {u['plan_status']}"

    def test_login_joao_regular(self, joao_login):
        u = joao_login["user"]
        assert u["email"] == JOAO["email"]
        assert u["is_admin"] is False
        assert u["plan_status"] != "owner"

    def test_clients_no_auth_returns_401(self, session):
        r = requests.get(f"{BASE_URL}/api/clients", timeout=15)
        assert r.status_code == 401

    def test_auth_me_returns_user(self, session, adr_h):
        r = session.get(f"{BASE_URL}/api/auth/me", headers=adr_h, timeout=15)
        assert r.status_code == 200
        j = r.json()
        assert j["email"] == ADRIANO["email"]
        assert j["is_admin"] is True

    def test_login_wrong_password(self, session):
        r = session.post(
            f"{BASE_URL}/api/auth/login",
            json={"email": ADRIANO["email"], "password": "wrong"},
            timeout=15,
        )
        assert r.status_code == 401


class TestTenantIsolation:
    def test_adriano_sees_only_his_clients(self, session, adr_h):
        r = session.get(f"{BASE_URL}/api/clients", headers=adr_h, timeout=15)
        assert r.status_code == 200
        names = [c["nome"] for c in r.json()]
        assert any("AAA" in n for n in names), f"adriano should see Cliente_AAA, got {names}"
        assert not any("BBB" in n for n in names), f"adriano should NOT see Cliente_BBB, got {names}"

    def test_joao_sees_only_his_clients(self, session, joao_h):
        r = session.get(f"{BASE_URL}/api/clients", headers=joao_h, timeout=15)
        assert r.status_code == 200
        names = [c["nome"] for c in r.json()]
        assert any("BBB" in n for n in names), f"joao should see Cliente_BBB, got {names}"
        assert not any("AAA" in n for n in names), f"joao should NOT see Cliente_AAA, got {names}"

    def test_new_client_only_visible_to_creator(self, session, adr_h, joao_h):
        marker = f"TEST_ISOL_{uuid.uuid4().hex[:8]}"
        r = session.post(
            f"{BASE_URL}/api/clients",
            json={"nome": marker, "telefone": "11999"},
            headers=adr_h, timeout=15,
        )
        assert r.status_code == 200
        cid = r.json()["id"]
        try:
            r1 = session.get(f"{BASE_URL}/api/clients", headers=adr_h, timeout=15).json()
            r2 = session.get(f"{BASE_URL}/api/clients", headers=joao_h, timeout=15).json()
            assert any(c["id"] == cid for c in r1), "adriano should see his new client"
            assert not any(c["id"] == cid for c in r2), \
                f"DATA LEAK: joao sees adriano's new client {cid}"
        finally:
            session.delete(f"{BASE_URL}/api/clients/{cid}", headers=adr_h, timeout=15)


# ============ B) Core business endpoints ============
class TestCalcAndOperations:
    def test_calc_preview_math(self, session, adr_h):
        # 3 cheques, 5% mensal, vencimentos 30/60/90 dias a partir de hoje
        from datetime import date, timedelta
        today = date.today()
        body = {
            "cheques": [
                {"valor": 1000, "vencimento": (today + timedelta(days=30)).isoformat()},
                {"valor": 1000, "vencimento": (today + timedelta(days=60)).isoformat()},
                {"valor": 1000, "vencimento": (today + timedelta(days=90)).isoformat()},
            ],
            "tipo_juros": "simples",
            "taxa": 5.0,
            "periodo_taxa": "mensal",
            "data_operacao": today.isoformat(),
        }
        r = session.post(f"{BASE_URL}/api/calc", json=body, headers=adr_h, timeout=15)
        assert r.status_code == 200, r.text
        j = r.json()
        # Expected: 50 + 100 + 150 = 300 juros total; bruto 3000 ; liquido 2700
        assert j["total_bruto"] == 3000.0
        assert abs(j["total_juros"] - 300.0) < 0.5, j
        assert abs(j["total_liquido"] - 2700.0) < 0.5, j

    def test_create_operation_and_cheque_flow(self, session, adr_h):
        from datetime import date, timedelta
        today = date.today()
        body = {
            "client_name": "TEST_OP_CLI",
            "cheques": [
                {"valor": 500, "vencimento": (today + timedelta(days=30)).isoformat(), "numero": "001"},
                {"valor": 500, "vencimento": (today + timedelta(days=60)).isoformat(), "numero": "002"},
            ],
            "tipo_juros": "simples",
            "taxa": 5.0,
            "periodo_taxa": "mensal",
            "data_operacao": today.isoformat(),
        }
        r = session.post(f"{BASE_URL}/api/operations", json=body, headers=adr_h, timeout=15)
        assert r.status_code == 200, r.text
        op = r.json()
        op_id = op["id"]
        assert len(op["cheques"]) == 2
        try:
            # GET by id
            r2 = session.get(f"{BASE_URL}/api/operations/{op_id}", headers=adr_h, timeout=15)
            assert r2.status_code == 200
            assert r2.json()["id"] == op_id

            # Receber cheque 0
            r3 = session.post(
                f"{BASE_URL}/api/operations/{op_id}/cheques/0/receber",
                headers=adr_h, timeout=15,
            )
            assert r3.status_code == 200
            assert r3.json()["cheques"][0]["recebido"] is True

            # Devolver cheque 0
            r4 = session.post(
                f"{BASE_URL}/api/operations/{op_id}/cheques/0/devolver",
                headers=adr_h, timeout=15,
            )
            assert r4.status_code == 200
            assert r4.json()["cheques"][0]["recebido"] is False

            # Receber juros parcial no cheque 0
            r5 = session.post(
                f"{BASE_URL}/api/operations/{op_id}/cheques/0/receber-juros",
                headers=adr_h, timeout=15,
            )
            assert r5.status_code == 200, r5.text
            ch0 = r5.json()["cheques"][0]
            assert ch0["juros_pago"] >= 0
            assert ch0["recebido"] is False
        finally:
            session.delete(f"{BASE_URL}/api/operations/{op_id}", headers=adr_h, timeout=15)

    def test_operation_tenant_isolation(self, session, adr_h, joao_h):
        """CRITICAL: operations must not leak across tenants."""
        from datetime import date, timedelta
        today = date.today()
        marker = f"TEST_OP_LEAK_{uuid.uuid4().hex[:6]}"
        body = {
            "client_name": marker,
            "cheques": [{"valor": 100, "vencimento": (today + timedelta(days=10)).isoformat()}],
            "tipo_juros": "simples", "taxa": 5.0, "periodo_taxa": "mensal",
            "data_operacao": today.isoformat(),
        }
        r = session.post(f"{BASE_URL}/api/operations", json=body, headers=adr_h, timeout=15)
        assert r.status_code == 200
        op_id = r.json()["id"]
        try:
            # joao should NOT see it via list
            j_list = session.get(f"{BASE_URL}/api/operations", headers=joao_h, timeout=15).json()
            assert not any(o["id"] == op_id for o in j_list), \
                f"DATA LEAK: joao sees adriano operation {op_id}"
            # joao should NOT be able to GET it directly
            j_get = session.get(f"{BASE_URL}/api/operations/{op_id}", headers=joao_h, timeout=15)
            assert j_get.status_code == 404, \
                f"DATA LEAK: joao can GET adriano operation {op_id}: {j_get.status_code} {j_get.text}"
        finally:
            session.delete(f"{BASE_URL}/api/operations/{op_id}", headers=adr_h, timeout=15)


class TestEmprestimos:
    def test_create_and_roll_emprestimo(self, session, adr_h):
        body = {
            "client_name": "TEST_EMP",
            "valor_principal": 10000,
            "taxa": 10.0,
            "periodo_taxa": "mensal",
            "tipo_juros": "simples",
            "prazo_dias": 30,
        }
        r = session.post(f"{BASE_URL}/api/emprestimos", json=body, headers=adr_h, timeout=15)
        assert r.status_code == 200, r.text
        e = r.json()
        eid = e["id"]
        assert e["valor_principal"] == 10000.0
        # juros 30 dias * 10% mensal = 1000
        assert abs(e["juros_total"] - 1000.0) < 0.5, e

        try:
            # Roll loan WITHOUT prazo_dias_extra (must keep same prazo_dias of 30)
            r2 = session.post(
                f"{BASE_URL}/api/emprestimos/{eid}/receber-juros",
                headers=adr_h, timeout=15,
            )
            assert r2.status_code == 200, r2.text
            rolled = r2.json()
            assert rolled["status"] == "aberto"
            assert rolled["prazo_dias"] == 30
            assert rolled["juros_pago"] > 0
        finally:
            session.delete(f"{BASE_URL}/api/emprestimos/{eid}", headers=adr_h, timeout=15)


class TestMovimentos:
    def test_despesa_a_pagar_flow(self, session, adr_h):
        # Snapshot dashboard
        s0 = session.get(f"{BASE_URL}/api/dashboard", headers=adr_h, timeout=15).json()
        d_pagar_before = s0["mov_despesa_a_pagar"]
        despesa_before = s0["mov_despesa"]
        saldo_before = s0["saldo_disponivel"]

        # Create despesa a pagar (não pago)
        body = {
            "tipo": "despesa", "valor": 250.55,
            "descricao": "TEST_DESP_APAGAR",
            "pago": False, "vencimento": "2026-08-01",
        }
        r = session.post(f"{BASE_URL}/api/movimentos", json=body, headers=adr_h, timeout=15)
        assert r.status_code == 200, r.text
        mid = r.json()["id"]
        assert r.json()["pago"] is False
        try:
            s1 = session.get(f"{BASE_URL}/api/dashboard", headers=adr_h, timeout=15).json()
            # Saldo NÃO deve cair
            assert abs(s1["saldo_disponivel"] - saldo_before) < 0.01, \
                f"saldo changed unexpectedly: {saldo_before}→{s1['saldo_disponivel']}"
            assert abs(s1["mov_despesa_a_pagar"] - (d_pagar_before + 250.55)) < 0.01

            # Pagar
            r2 = session.post(f"{BASE_URL}/api/movimentos/{mid}/pagar", headers=adr_h, timeout=15)
            assert r2.status_code == 200
            assert r2.json()["pago"] is True
            s2 = session.get(f"{BASE_URL}/api/dashboard", headers=adr_h, timeout=15).json()
            assert abs(s2["mov_despesa"] - (despesa_before + 250.55)) < 0.01
            assert abs(s2["saldo_disponivel"] - (saldo_before - 250.55)) < 0.01

            # Desfazer
            r3 = session.post(
                f"{BASE_URL}/api/movimentos/{mid}/desfazer-pagamento",
                headers=adr_h, timeout=15,
            )
            assert r3.status_code == 200
            assert r3.json()["pago"] is False
            s3 = session.get(f"{BASE_URL}/api/dashboard", headers=adr_h, timeout=15).json()
            assert abs(s3["saldo_disponivel"] - saldo_before) < 0.01
        finally:
            session.delete(f"{BASE_URL}/api/movimentos/{mid}", headers=adr_h, timeout=15)

    def test_pagar_404(self, session, adr_h):
        r = session.post(
            f"{BASE_URL}/api/movimentos/nonexistent-id/pagar", headers=adr_h, timeout=15,
        )
        assert r.status_code == 404


# ============ C) Dashboard & aggregations ============
class TestDashboard:
    def test_dashboard_has_expected_keys(self, session, adr_h):
        r = session.get(f"{BASE_URL}/api/dashboard", headers=adr_h, timeout=15)
        assert r.status_code == 200
        j = r.json()
        expected = {
            "saldo_disponivel", "mov_despesa_a_pagar", "mov_despesa",
            "mov_aporte", "mov_retirada", "mes_juros", "mes_volume",
            "cheques_qtd", "emprestimos_qtd", "saldo_caixa",
            "capital_emprestado", "saldo_a_receber",
        }
        missing = expected - set(j.keys())
        assert not missing, f"dashboard missing keys: {missing}"
        assert len(j.keys()) >= 25, f"expected 25+ keys, got {len(j.keys())}"

    def test_devedores(self, session, adr_h):
        r = session.get(f"{BASE_URL}/api/devedores", headers=adr_h, timeout=15)
        assert r.status_code == 200
        j = r.json()
        assert "items" in j and "total_devedores" in j and "qtd_clientes" in j
        for it in j["items"]:
            assert "telefone" in it

    def test_dividas(self, session, adr_h):
        r = session.get(f"{BASE_URL}/api/dividas", headers=adr_h, timeout=15)
        assert r.status_code == 200
        j = r.json()
        assert "items" in j and "total_aberto" in j
        # sort by vencimento ascending
        vs = [i["vencimento"] for i in j["items"]]
        assert vs == sorted(vs), "dividas should be sorted by vencimento asc"

    def test_dividas_pagas(self, session, adr_h):
        r = session.get(f"{BASE_URL}/api/dividas-pagas", headers=adr_h, timeout=15)
        assert r.status_code == 200
        j = r.json()
        assert "items" in j and "total" in j


# ============ D) Free mode ============
class TestFreeMode:
    def test_plan_for_owner(self, session, adr_h):
        r = session.get(f"{BASE_URL}/api/billing/plan", headers=adr_h, timeout=15)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["plan_status"] == "owner"
        assert j["days_left"] == 9999
        assert j["is_active"] is True

    def test_plan_for_regular_user(self, session, joao_h):
        r = session.get(f"{BASE_URL}/api/billing/plan", headers=joao_h, timeout=15)
        assert r.status_code == 200
        j = r.json()
        # In free mode, joao still has trial (10y default)
        assert j["is_active"] is True

    def test_regular_user_can_write_in_free_mode(self, session, joao_h):
        """BILLING_ENABLED=false → joao can create movimentos even if 'expired'."""
        r = session.post(
            f"{BASE_URL}/api/movimentos",
            json={"tipo": "aporte", "valor": 1.0, "descricao": "TEST_FREEMODE"},
            headers=joao_h, timeout=15,
        )
        assert r.status_code == 200, f"Expected free-mode write to succeed, got {r.status_code} {r.text}"
        mid = r.json()["id"]
        session.delete(f"{BASE_URL}/api/movimentos/{mid}", headers=joao_h, timeout=15)

    def test_admin_users_endpoint(self, session, adr_h):
        r = session.get(f"{BASE_URL}/api/billing/admin/usuarios", headers=adr_h, timeout=15)
        assert r.status_code == 200
        assert isinstance(r.json(), list)

    def test_admin_users_forbidden_for_regular(self, session, joao_h):
        r = session.get(f"{BASE_URL}/api/billing/admin/usuarios", headers=joao_h, timeout=15)
        assert r.status_code == 403


# ============ E) Regression smoke ============
class TestRegression:
    def test_invalid_token_401(self, session):
        r = session.get(
            f"{BASE_URL}/api/clients",
            headers={"Authorization": "Bearer invalid-junk-token"},
            timeout=15,
        )
        assert r.status_code == 401

    def test_list_emprestimos(self, session, adr_h):
        r = session.get(f"{BASE_URL}/api/emprestimos", headers=adr_h, timeout=15)
        assert r.status_code == 200
        assert isinstance(r.json(), list)

    def test_list_movimentos(self, session, adr_h):
        r = session.get(f"{BASE_URL}/api/movimentos", headers=adr_h, timeout=15)
        assert r.status_code == 200
        assert isinstance(r.json(), list)
