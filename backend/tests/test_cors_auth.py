"""
CORS + auth endpoint validation after CORS allowlist fix.
Tests preflight from multiple origins + full login/register/me flow with Vercel origin.
"""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("BACKEND_INTERNAL_URL", "http://localhost:8001")
VERCEL_ORIGIN = "https://jurosa-com.vercel.app"
EMERGENT_ORIGIN = "https://mobile-forge-381.preview.emergentagent.com"

# Existing user from /app/memory/test_credentials.md
EXISTING_EMAIL = "joao@teste.com"
EXISTING_PASSWORD = "senha123"


# -------- CORS preflight tests --------
class TestCORSPreflight:
    def _preflight(self, origin: str, path: str = "/api/auth/login"):
        return requests.options(
            f"{BASE_URL}{path}",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type,authorization",
            },
            timeout=10,
        )

    def test_preflight_vercel_origin(self):
        r = self._preflight(VERCEL_ORIGIN)
        assert r.status_code == 200, f"preflight failed: {r.status_code} {r.text}"
        assert r.headers.get("access-control-allow-origin") == VERCEL_ORIGIN
        assert r.headers.get("access-control-allow-credentials") == "true"

    def test_preflight_emergent_preview_origin(self):
        r = self._preflight(EMERGENT_ORIGIN)
        assert r.status_code == 200
        assert r.headers.get("access-control-allow-origin") == EMERGENT_ORIGIN
        assert r.headers.get("access-control-allow-credentials") == "true"

    def test_preflight_random_vercel_subdomain(self):
        origin = "https://foo-bar-123.vercel.app"
        r = self._preflight(origin)
        assert r.status_code == 200
        assert r.headers.get("access-control-allow-origin") == origin

    def test_preflight_localhost_8081(self):
        origin = "http://localhost:8081"
        r = self._preflight(origin)
        assert r.status_code == 200
        assert r.headers.get("access-control-allow-origin") == origin

    def test_preflight_disallowed_origin(self):
        origin = "https://evil.example.com"
        r = self._preflight(origin)
        acao = r.headers.get("access-control-allow-origin")
        # Starlette CORSMiddleware should NOT echo the origin back for disallowed origins.
        assert acao != origin, (
            f"Disallowed origin was echoed back: acao={acao}"
        )


# -------- Auth endpoint tests with Vercel origin --------
@pytest.fixture(scope="module")
def fresh_user():
    """Create a fresh test user for isolated auth flow tests."""
    email = f"test_cors_{uuid.uuid4().hex[:10]}@example.com"
    password = "StrongPass!234"
    name = "TEST_CORS_User"
    r = requests.post(
        f"{BASE_URL}/api/auth/register",
        headers={"Origin": VERCEL_ORIGIN, "Content-Type": "application/json"},
        json={"email": email, "password": password, "name": name},
        timeout=15,
    )
    assert r.status_code in (200, 201), f"register failed: {r.status_code} {r.text}"
    # CORS header should echo back
    assert r.headers.get("access-control-allow-origin") == VERCEL_ORIGIN
    return {"email": email, "password": password, "name": name}


class TestAuthWithVercelOrigin:
    def test_login_existing_user_with_vercel_origin(self):
        r = requests.post(
            f"{BASE_URL}/api/auth/login",
            headers={"Origin": VERCEL_ORIGIN, "Content-Type": "application/json"},
            json={"email": EXISTING_EMAIL, "password": EXISTING_PASSWORD},
            timeout=15,
        )
        assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
        body = r.json()
        # Auth returns access_token (JWT for local login)
        assert "access_token" in body, f"missing access_token: {body}"
        assert body.get("token_type") == "bearer"
        assert body.get("user", {}).get("email") == EXISTING_EMAIL
        # CORS header must be echoed
        assert r.headers.get("access-control-allow-origin") == VERCEL_ORIGIN
        assert r.headers.get("access-control-allow-credentials") == "true"

    def test_register_fresh_user_with_vercel_origin(self, fresh_user):
        # Fixture already asserted 200/201 + CORS header.
        assert fresh_user["email"].startswith("test_cors_")

    def test_login_fresh_user_and_call_me(self, fresh_user):
        # Login
        r = requests.post(
            f"{BASE_URL}/api/auth/login",
            headers={"Origin": VERCEL_ORIGIN, "Content-Type": "application/json"},
            json={"email": fresh_user["email"], "password": fresh_user["password"]},
            timeout=15,
        )
        assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
        assert r.headers.get("access-control-allow-origin") == VERCEL_ORIGIN
        token = r.json().get("access_token")
        assert token, "no access_token in login response"

        # Authenticated /api/auth/me call with Vercel origin
        r2 = requests.get(
            f"{BASE_URL}/api/auth/me",
            headers={
                "Origin": VERCEL_ORIGIN,
                "Authorization": f"Bearer {token}",
            },
            timeout=15,
        )
        assert r2.status_code == 200, f"/me failed: {r2.status_code} {r2.text}"
        assert r2.headers.get("access-control-allow-origin") == VERCEL_ORIGIN
        me = r2.json()
        assert me.get("email") == fresh_user["email"]

    def test_login_wrong_password_still_has_cors(self):
        """Even on 401, CORS headers must be present so the browser doesn't hide the response."""
        r = requests.post(
            f"{BASE_URL}/api/auth/login",
            headers={"Origin": VERCEL_ORIGIN, "Content-Type": "application/json"},
            json={"email": EXISTING_EMAIL, "password": "wrong_pw"},
            timeout=15,
        )
        assert r.status_code == 401
        assert r.headers.get("access-control-allow-origin") == VERCEL_ORIGIN
