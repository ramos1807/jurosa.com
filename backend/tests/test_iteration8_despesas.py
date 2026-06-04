"""Tests for new despesas (expenses) endpoints with vencimento + pago fields.

Covers:
- POST /api/movimentos with pago=False (a pagar)
- POST /api/movimentos with pago=True (default)
- POST /api/movimentos/{mid}/pagar
- POST /api/movimentos/{mid}/desfazer-pagamento
- GET /api/dashboard returns mov_despesa + mov_despesa_a_pagar
- Regression: retirada / aporte still functional
"""
import os
import pytest
import requests

BASE_URL = os.environ.get(
    "EXPO_BACKEND_URL",
    os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://mobile-forge-381.preview.emergentagent.com"),
).rstrip("/")


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def created_ids():
    return {"ids": []}


def _get_dash(api):
    r = api.get(f"{BASE_URL}/api/dashboard", timeout=15)
    assert r.status_code == 200, r.text
    return r.json()


def _delete_mov(api, mid):
    try:
        api.delete(f"{BASE_URL}/api/movimentos/{mid}", timeout=10)
    except Exception:
        pass


@pytest.fixture(scope="module", autouse=True)
def _cleanup(api, created_ids):
    yield
    for mid in created_ids["ids"]:
        _delete_mov(api, mid)


class TestDespesasFlow:
    """End-to-end tests for despesas a pagar."""

    def test_01_health(self, api):
        r = api.get(f"{BASE_URL}/api/", timeout=10)
        assert r.status_code == 200
        assert "message" in r.json()

    def test_02_dashboard_baseline_has_new_field(self, api):
        d = _get_dash(api)
        assert "mov_despesa" in d
        assert "mov_despesa_a_pagar" in d
        assert isinstance(d["mov_despesa"], (int, float))
        assert isinstance(d["mov_despesa_a_pagar"], (int, float))

    def test_03_create_despesa_a_pagar_does_not_subtract_saldo(self, api, created_ids):
        before = _get_dash(api)
        saldo_before = before["saldo_disponivel"]
        a_pagar_before = before["mov_despesa_a_pagar"]
        despesa_before = before["mov_despesa"]

        payload = {
            "tipo": "despesa",
            "valor": 123.45,
            "descricao": "TEST_despesa_a_pagar",
            "vencimento": "2026-07-15",
            "pago": False,
        }
        r = api.post(f"{BASE_URL}/api/movimentos", json=payload, timeout=10)
        assert r.status_code == 200, r.text
        m = r.json()
        created_ids["ids"].append(m["id"])
        created_ids["pending_id"] = m["id"]

        # data shape
        assert m["tipo"] == "despesa"
        assert m["valor"] == 123.45
        assert m["pago"] is False
        assert m["vencimento"] == "2026-07-15"
        assert m["data_pagamento"] is None

        after = _get_dash(api)
        # saldo should be UNCHANGED (still equal)
        assert round(after["saldo_disponivel"], 2) == round(saldo_before, 2), (
            f"saldo should not change for despesa a pagar. before={saldo_before} after={after['saldo_disponivel']}"
        )
        assert round(after["mov_despesa_a_pagar"], 2) == round(a_pagar_before + 123.45, 2)
        assert round(after["mov_despesa"], 2) == round(despesa_before, 2)

    def test_04_create_despesa_paga_reduces_saldo(self, api, created_ids):
        before = _get_dash(api)
        saldo_before = before["saldo_disponivel"]
        despesa_before = before["mov_despesa"]
        a_pagar_before = before["mov_despesa_a_pagar"]

        payload = {
            "tipo": "despesa",
            "valor": 50.00,
            "descricao": "TEST_despesa_paga",
        }
        r = api.post(f"{BASE_URL}/api/movimentos", json=payload, timeout=10)
        assert r.status_code == 200, r.text
        m = r.json()
        created_ids["ids"].append(m["id"])
        created_ids["paid_id"] = m["id"]

        assert m["pago"] is True
        assert m["data_pagamento"] is not None  # set to today

        after = _get_dash(api)
        assert round(after["mov_despesa"], 2) == round(despesa_before + 50.0, 2)
        assert round(after["mov_despesa_a_pagar"], 2) == round(a_pagar_before, 2)
        assert round(after["saldo_disponivel"], 2) == round(saldo_before - 50.0, 2), (
            f"saldo should reduce by 50. before={saldo_before} after={after['saldo_disponivel']}"
        )

    def test_05_pagar_pending_moves_to_paid(self, api, created_ids):
        mid = created_ids["pending_id"]
        before = _get_dash(api)

        r = api.post(f"{BASE_URL}/api/movimentos/{mid}/pagar", timeout=10)
        assert r.status_code == 200, r.text
        m = r.json()
        assert m["pago"] is True
        assert m["data_pagamento"] is not None
        # data should equal today (= data_pagamento)
        assert m["data"] == m["data_pagamento"]

        after = _get_dash(api)
        # 123.45 moved from a_pagar → despesa, saldo reduced by 123.45
        assert round(after["mov_despesa"], 2) == round(before["mov_despesa"] + 123.45, 2)
        assert round(after["mov_despesa_a_pagar"], 2) == round(before["mov_despesa_a_pagar"] - 123.45, 2)
        assert round(after["saldo_disponivel"], 2) == round(before["saldo_disponivel"] - 123.45, 2)

    def test_06_desfazer_pagamento_reverts(self, api, created_ids):
        mid = created_ids["pending_id"]
        before = _get_dash(api)

        r = api.post(f"{BASE_URL}/api/movimentos/{mid}/desfazer-pagamento", timeout=10)
        assert r.status_code == 200, r.text
        m = r.json()
        assert m["pago"] is False
        assert m["data_pagamento"] is None

        after = _get_dash(api)
        # 123.45 moved back: despesa -123.45, a_pagar +123.45, saldo +123.45
        assert round(after["mov_despesa"], 2) == round(before["mov_despesa"] - 123.45, 2)
        assert round(after["mov_despesa_a_pagar"], 2) == round(before["mov_despesa_a_pagar"] + 123.45, 2)
        assert round(after["saldo_disponivel"], 2) == round(before["saldo_disponivel"] + 123.45, 2)

    def test_07_pagar_unknown_id_returns_404(self, api):
        r = api.post(f"{BASE_URL}/api/movimentos/does-not-exist/pagar", timeout=10)
        assert r.status_code == 404

    def test_08_desfazer_unknown_id_returns_404(self, api):
        r = api.post(f"{BASE_URL}/api/movimentos/does-not-exist/desfazer-pagamento", timeout=10)
        assert r.status_code == 404


# ---- Regression on retirada / aporte ----
class TestMovimentosRegression:
    def test_aporte_increases_saldo(self, api, created_ids):
        before = _get_dash(api)
        r = api.post(
            f"{BASE_URL}/api/movimentos",
            json={"tipo": "aporte", "valor": 200, "descricao": "TEST_aporte"},
            timeout=10,
        )
        assert r.status_code == 200
        m = r.json()
        created_ids["ids"].append(m["id"])
        after = _get_dash(api)
        assert round(after["mov_aporte"], 2) == round(before["mov_aporte"] + 200, 2)
        assert round(after["saldo_disponivel"], 2) == round(before["saldo_disponivel"] + 200, 2)

    def test_retirada_reduces_saldo(self, api, created_ids):
        before = _get_dash(api)
        r = api.post(
            f"{BASE_URL}/api/movimentos",
            json={"tipo": "retirada", "valor": 75, "descricao": "TEST_retirada"},
            timeout=10,
        )
        assert r.status_code == 200
        m = r.json()
        created_ids["ids"].append(m["id"])
        after = _get_dash(api)
        assert round(after["mov_retirada"], 2) == round(before["mov_retirada"] + 75, 2)
        assert round(after["saldo_disponivel"], 2) == round(before["saldo_disponivel"] - 75, 2)

    def test_list_movimentos_returns_created(self, api, created_ids):
        r = api.get(f"{BASE_URL}/api/movimentos", timeout=10)
        assert r.status_code == 200
        rows = r.json()
        ids = {m["id"] for m in rows}
        for mid in created_ids["ids"]:
            assert mid in ids, f"created movimento {mid} should appear in list"
