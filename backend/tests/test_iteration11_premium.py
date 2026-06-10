"""Iteration 11 — Premium subscription system (Google Play IAP + lifetime owners + trial gating).

Coverage:
A) GET /api/billing/plan — returns plan info; owner → "owner" 9999d / is_active=true
B) POST /api/iap/google/verify — dev_mock when GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is empty
C) POST /api/iap/google/refresh — reuses saved purchase_token
D) Multiple OWNER_EMAIL (comma-separated) — both adriano@credfacil.com and
   adrianoramos4m@hotmail.com get plan_status="owner", is_admin=true
E) BILLING_ENABLED=true gating — owners NOT blocked on POST clients/operations/emprestimos/movimentos
F) New user via register — gets trial_ends_at ≈ now+7d, plan_status="trial", and can create

Credentials (see /app/memory/test_credentials.md):
- adriano@credfacil.com / senha123                (owner)
- adrianoramos4m@hotmail.com / senha123           (owner, lifetime)
- joao@teste.com / senha123                       (regular)
"""
import os
import uuid
import pytest
import requests
from datetime import datetime, timezone, timedelta

BASE_URL = os.environ.get("EXPO_BACKEND_URL", "https://mobile-forge-381.preview.emergentagent.com").rstrip("/")

OWNER1 = {"email": "adriano@credfacil.com", "password": "senha123"}
OWNER2 = {"email": "adrianoramos4m@hotmail.com", "password": "senha123"}
REGULAR = {"email": "joao@teste.com", "password": "senha123"}


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


def _login(session, creds):
    r = session.post(f"{BASE_URL}/api/auth/login", json=creds, timeout=20)
    assert r.status_code == 200, f"Login failed for {creds['email']}: {r.status_code} {r.text}"
    j = r.json()
    return j["access_token"], j["user"]


def _hdr(tok):
    return {"Authorization": f"Bearer {tok}"}


# ==============================================================
# A) GET /api/billing/plan
# ==============================================================
class TestBillingPlan:
    def test_unauthenticated_returns_401(self, session):
        r = session.get(f"{BASE_URL}/api/billing/plan", timeout=15)
        assert r.status_code == 401

    def test_owner1_plan_is_owner(self, session):
        tok, _ = _login(session, OWNER1)
        r = session.get(f"{BASE_URL}/api/billing/plan", headers=_hdr(tok), timeout=15)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["plan_status"] == "owner"
        assert j["is_active"] is True
        assert j["days_left"] == 9999
        assert j["preco"] == 39.99
        assert "pix_chave" in j and "pix_nome" in j

    def test_owner2_plan_is_owner(self, session):
        tok, _ = _login(session, OWNER2)
        r = session.get(f"{BASE_URL}/api/billing/plan", headers=_hdr(tok), timeout=15)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["plan_status"] == "owner", f"adrianoramos4m must be owner via OWNER_EMAIL list, got {j}"
        assert j["is_active"] is True
        assert j["days_left"] == 9999

    def test_regular_user_plan_is_trial_or_active(self, session):
        tok, _ = _login(session, REGULAR)
        r = session.get(f"{BASE_URL}/api/billing/plan", headers=_hdr(tok), timeout=15)
        assert r.status_code == 200, r.text
        j = r.json()
        # joao has old trial_ends_at far in future (2036), so still trial/is_active=true
        assert j["plan_status"] in ("trial", "active", "expired")
        assert j["preco"] == 39.99


# ==============================================================
# D) /api/auth/me reflects owner status for both OWNER_EMAILs
# ==============================================================
class TestOwnerEmailList:
    def test_owner1_me_is_admin(self, session):
        tok, user = _login(session, OWNER1)
        r = session.get(f"{BASE_URL}/api/auth/me", headers=_hdr(tok), timeout=15)
        assert r.status_code == 200
        u = r.json()
        assert u["plan_status"] == "owner", u
        assert u["is_admin"] is True, u

    def test_owner2_me_is_admin(self, session):
        tok, user = _login(session, OWNER2)
        r = session.get(f"{BASE_URL}/api/auth/me", headers=_hdr(tok), timeout=15)
        assert r.status_code == 200
        u = r.json()
        assert u["plan_status"] == "owner", u
        assert u["is_admin"] is True, u

    def test_regular_me_not_admin(self, session):
        tok, _ = _login(session, REGULAR)
        r = session.get(f"{BASE_URL}/api/auth/me", headers=_hdr(tok), timeout=15)
        assert r.status_code == 200
        u = r.json()
        assert u["is_admin"] is False
        assert u["plan_status"] != "owner"


# ==============================================================
# B) POST /api/iap/google/verify — dev_mock path
# ==============================================================
class TestIAPVerify:
    def test_verify_unauthenticated(self, session):
        r = session.post(
            f"{BASE_URL}/api/iap/google/verify",
            json={"product_id": "juro_premium_mensal", "purchase_token": "tok-x"},
            timeout=15,
        )
        assert r.status_code == 401

    def test_verify_wrong_product_400(self, session):
        tok, _ = _login(session, REGULAR)
        r = session.post(
            f"{BASE_URL}/api/iap/google/verify",
            headers=_hdr(tok),
            json={"product_id": "wrong_product", "purchase_token": "tok-x"},
            timeout=15,
        )
        assert r.status_code == 400, r.text

    def test_verify_empty_token_400(self, session):
        tok, _ = _login(session, REGULAR)
        r = session.post(
            f"{BASE_URL}/api/iap/google/verify",
            headers=_hdr(tok),
            json={"product_id": "juro_premium_mensal", "purchase_token": ""},
            timeout=15,
        )
        assert r.status_code == 400, r.text

    def test_verify_dev_mock_activates(self, session):
        tok, _ = _login(session, REGULAR)
        token = f"test-tok-{uuid.uuid4().hex[:10]}"
        r = session.post(
            f"{BASE_URL}/api/iap/google/verify",
            headers=_hdr(tok),
            json={"product_id": "juro_premium_mensal", "purchase_token": token},
            timeout=20,
        )
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["source"] == "dev_mock"
        assert j["is_active"] is True
        assert j["status"] == "active"
        # expiry ~ now+30d
        exp = datetime.fromisoformat(j["expiry_time"])
        delta = exp - datetime.now(timezone.utc)
        assert 29 <= delta.days <= 31, f"expected ~30d, got {delta.days}"

        # Verify persistence: /me now shows plan_status=active and /billing/plan shows active
        me = session.get(f"{BASE_URL}/api/auth/me", headers=_hdr(tok), timeout=15).json()
        assert me["plan_renews_at"] is not None
        plan = session.get(f"{BASE_URL}/api/billing/plan", headers=_hdr(tok), timeout=15).json()
        assert plan["is_active"] is True
        assert plan["plan_status"] == "active"
        assert plan["plan_renews_at"] is not None


# ==============================================================
# C) POST /api/iap/google/refresh
# ==============================================================
class TestIAPRefresh:
    def test_refresh_after_verify(self, session):
        tok, _ = _login(session, REGULAR)
        # ensure a token is saved
        token = f"refresh-tok-{uuid.uuid4().hex[:10]}"
        session.post(
            f"{BASE_URL}/api/iap/google/verify",
            headers=_hdr(tok),
            json={"product_id": "juro_premium_mensal", "purchase_token": token},
            timeout=20,
        )
        # now refresh
        r = session.post(f"{BASE_URL}/api/iap/google/refresh", headers=_hdr(tok), timeout=20)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["source"] == "dev_mock"
        assert j["is_active"] is True

    def test_refresh_without_token_returns_404(self, session):
        # Create a brand new user that has never bought
        new_email = f"TEST_norefresh_{uuid.uuid4().hex[:6]}@example.com"
        rr = session.post(
            f"{BASE_URL}/api/auth/register",
            json={"email": new_email, "password": "senha123", "name": "TEST norefresh"},
            timeout=20,
        )
        assert rr.status_code == 200, rr.text
        # login to get token
        lj = session.post(
            f"{BASE_URL}/api/auth/login",
            json={"email": new_email, "password": "senha123"},
            timeout=20,
        ).json()
        tok = lj["access_token"]
        r = session.post(f"{BASE_URL}/api/iap/google/refresh", headers=_hdr(tok), timeout=15)
        assert r.status_code == 404, r.text


# ==============================================================
# E) Gating — owners NOT blocked even with BILLING_ENABLED=true
# ==============================================================
class TestOwnerGatingExempt:
    """Owners must be able to POST /clients, /operations, /emprestimos, /movimentos
    even with BILLING_ENABLED=true (regardless of trial state)."""

    @pytest.fixture(scope="class")
    def owner_token(self, session):
        tok, _ = _login(session, OWNER2)  # adrianoramos4m
        return tok

    @pytest.fixture(scope="class")
    def owner_client(self, session, owner_token):
        """Create a tagged client; return its id for use by operation/loan tests."""
        payload = {"nome": f"TEST_ItemOwner_{uuid.uuid4().hex[:6]}", "telefone": "+5591999999999"}
        r = session.post(f"{BASE_URL}/api/clients", headers=_hdr(owner_token), json=payload, timeout=15)
        assert r.status_code in (200, 201), r.text
        cid = r.json()["id"]
        yield cid
        # cleanup
        try:
            session.delete(f"{BASE_URL}/api/clients/{cid}", headers=_hdr(owner_token), timeout=10)
        except Exception:
            pass

    def test_owner_create_client_not_blocked(self, session, owner_token):
        payload = {"nome": f"TEST_OwClient_{uuid.uuid4().hex[:6]}", "telefone": "+5591988887777"}
        r = session.post(f"{BASE_URL}/api/clients", headers=_hdr(owner_token), json=payload, timeout=15)
        assert r.status_code in (200, 201), f"Owner should NOT be 402-blocked. Got {r.status_code} {r.text}"
        assert r.status_code != 402
        cid = r.json().get("id")
        if cid:
            session.delete(f"{BASE_URL}/api/clients/{cid}", headers=_hdr(owner_token), timeout=10)

    def test_owner_create_operation_not_blocked(self, session, owner_token, owner_client):
        payload = {
            "client_id": owner_client,
            "cheques": [{"valor": 1000.0, "vencimento": "2026-12-31", "dias": 30}],
            "tipo_juros": "simples",
            "taxa": 5.0,
            "periodo_taxa": "mensal",
            "data_operacao": "2026-01-01",
        }
        r = session.post(f"{BASE_URL}/api/operations", headers=_hdr(owner_token), json=payload, timeout=15)
        assert r.status_code != 402, r.text
        assert r.status_code in (200, 201), r.text

    def test_owner_create_emprestimo_not_blocked(self, session, owner_token, owner_client):
        payload = {
            "client_id": owner_client,
            "valor_principal": 1000.0,
            "taxa": 5.0,
            "periodo_taxa": "mensal",
            "tipo_juros": "simples",
            "data_emprestimo": "2026-01-01",
            "prazo_dias": 30,
        }
        r = session.post(f"{BASE_URL}/api/emprestimos", headers=_hdr(owner_token), json=payload, timeout=15)
        assert r.status_code != 402, r.text
        assert r.status_code in (200, 201), r.text

    def test_owner_create_movimento_not_blocked(self, session, owner_token):
        payload = {
            "tipo": "despesa",
            "categoria": "Outros",
            "descricao": f"TEST_OwnerDespesa_{uuid.uuid4().hex[:6]}",
            "valor": 10.0,
            "data": "2026-01-01",
        }
        r = session.post(f"{BASE_URL}/api/movimentos", headers=_hdr(owner_token), json=payload, timeout=15)
        assert r.status_code != 402, r.text
        assert r.status_code in (200, 201), r.text


# ==============================================================
# F) New user trial + can write during trial
# ==============================================================
class TestNewUserTrial:
    @pytest.fixture(scope="class")
    def new_user(self, session):
        email = f"TEST_trial_{uuid.uuid4().hex[:6]}@example.com"
        r = session.post(
            f"{BASE_URL}/api/auth/register",
            json={"email": email, "password": "senha123", "name": "TEST Trial"},
            timeout=20,
        )
        assert r.status_code == 200, r.text
        u = r.json()
        # login
        lj = session.post(
            f"{BASE_URL}/api/auth/login",
            json={"email": email, "password": "senha123"},
            timeout=20,
        ).json()
        return {"email": email, "token": lj["access_token"], "user": u}

    def test_register_sets_trial_7_days(self, new_user):
        u = new_user["user"]
        assert u["plan_status"] == "trial", u
        assert u["trial_ends_at"] is not None
        end = datetime.fromisoformat(u["trial_ends_at"])
        delta = end - datetime.now(timezone.utc)
        # Allow small skew; should be ~7d
        assert 6 <= delta.days <= 7, f"trial should be ~7 days, got {delta.days} ({delta})"

    def test_plan_endpoint_trial(self, session, new_user):
        r = session.get(f"{BASE_URL}/api/billing/plan", headers=_hdr(new_user["token"]), timeout=15)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["plan_status"] == "trial"
        assert j["is_active"] is True
        assert 5 <= j["days_left"] <= 7

    def test_trial_user_can_create_client(self, session, new_user):
        payload = {"nome": f"TEST_TrialClient_{uuid.uuid4().hex[:6]}", "telefone": "+5591977776666"}
        r = session.post(
            f"{BASE_URL}/api/clients", headers=_hdr(new_user["token"]), json=payload, timeout=15
        )
        assert r.status_code != 402, f"trial user must be able to write: {r.text}"
        assert r.status_code in (200, 201), r.text


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
