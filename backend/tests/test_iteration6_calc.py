"""Iteration 6 backend tests: /api/calc must compute juros for ALL cheques and
must not 500 when receiving a malformed date string."""
import os
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
assert BASE_URL, "EXPO_PUBLIC_BACKEND_URL must be set"


@pytest.fixture
def api_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


# --- /api/calc with 2 cheques: both must be calculated -------------------
class TestCalcMultipleCheques:
    def test_two_cheques_both_calculated(self, api_client):
        payload = {
            "cheques": [
                {"valor": 1000, "vencimento": "2026-04-15"},
                {"valor": 2000, "vencimento": "2026-05-15"},
            ],
            "tipo_juros": "simples",
            "taxa": 5,
            "periodo_taxa": "mensal",
            "data_operacao": "2026-02-15",
        }
        r = api_client.post(f"{BASE_URL}/api/calc", json=payload)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "cheques" in data
        assert len(data["cheques"]) == 2

        # cheque 0: 1000 * 5% * (59/30) = 98.33
        c0 = data["cheques"][0]
        assert c0["dias"] == 59, f"expected 59 dias, got {c0['dias']}"
        assert abs(c0["juros"] - 98.33) < 0.05, f"cheque0 juros={c0['juros']}"
        assert abs(c0["liquido"] - 901.67) < 0.05

        # cheque 1: 2000 * 5% * (89/30) = 296.67
        c1 = data["cheques"][1]
        assert c1["dias"] == 89, f"expected 89 dias, got {c1['dias']}"
        assert abs(c1["juros"] - 296.67) < 0.05, f"cheque1 juros={c1['juros']}"
        assert abs(c1["liquido"] - 1703.33) < 0.05

        assert abs(data["total_bruto"] - 3000.0) < 0.01
        assert abs(data["total_juros"] - 395.00) < 0.05
        assert abs(data["total_liquido"] - 2605.00) < 0.05

    def test_three_cheques_indices_aligned(self, api_client):
        """Simulate the front-end preview payload: includes a placeholder cheque
        (valor=0, venc=data_operacao) so the response indices line up."""
        payload = {
            "cheques": [
                {"valor": 1000, "vencimento": "2026-04-15"},
                {"valor": 0, "vencimento": "2026-02-15"},  # placeholder, dias=0
                {"valor": 2000, "vencimento": "2026-05-15"},
            ],
            "tipo_juros": "simples",
            "taxa": 5,
            "periodo_taxa": "mensal",
            "data_operacao": "2026-02-15",
        }
        r = api_client.post(f"{BASE_URL}/api/calc", json=payload)
        assert r.status_code == 200, r.text
        cheques = r.json()["cheques"]
        assert len(cheques) == 3
        assert abs(cheques[0]["juros"] - 98.33) < 0.05
        assert cheques[1]["juros"] == 0.0  # placeholder
        assert cheques[1]["dias"] == 0
        assert abs(cheques[2]["juros"] - 296.67) < 0.05


# --- /api/calc resilience to malformed date strings -----------------------
class TestCalcMalformedDate:
    def test_malformed_data_operacao_does_not_500(self, api_client):
        payload = {
            "cheques": [{"valor": 1000, "vencimento": "2026-04-15"}],
            "tipo_juros": "simples",
            "taxa": 5,
            "periodo_taxa": "mensal",
            "data_operacao": "5072-00-03",  # malformed
        }
        r = api_client.post(f"{BASE_URL}/api/calc", json=payload)
        assert r.status_code == 200, f"expected 200, got {r.status_code} body={r.text}"
        data = r.json()
        assert len(data["cheques"]) == 1
        # Should fall back to today — vencimento is in the past relative to today
        # since today is Jan 2026, 2026-04-15 is ~89 days out.
        assert data["cheques"][0]["dias"] >= 0

    def test_malformed_vencimento_does_not_500(self, api_client):
        payload = {
            "cheques": [{"valor": 1000, "vencimento": "abcd-ef-gh"}],
            "tipo_juros": "simples",
            "taxa": 5,
            "periodo_taxa": "mensal",
            "data_operacao": "2026-02-15",
        }
        r = api_client.post(f"{BASE_URL}/api/calc", json=payload)
        assert r.status_code == 200, f"expected 200, got {r.status_code} body={r.text}"
        data = r.json()
        # Fallback vencimento = today. Either dias=0 if today < data_operacao,
        # or dias>0 if today > data_operacao. Either way must not 500.
        assert data["cheques"][0]["dias"] >= 0

    def test_empty_string_data_operacao(self, api_client):
        payload = {
            "cheques": [{"valor": 1000, "vencimento": "2026-04-15"}],
            "tipo_juros": "simples",
            "taxa": 5,
            "periodo_taxa": "mensal",
            "data_operacao": "",
        }
        r = api_client.post(f"{BASE_URL}/api/calc", json=payload)
        # empty string is falsy → goes to today branch
        assert r.status_code == 200, r.text


# --- /api/calc with empty cheques shouldn't 500 ---------------------------
class TestCalcEdgeCases:
    def test_empty_cheques_list(self, api_client):
        payload = {
            "cheques": [],
            "tipo_juros": "simples",
            "taxa": 5,
            "periodo_taxa": "mensal",
            "data_operacao": "2026-02-15",
        }
        r = api_client.post(f"{BASE_URL}/api/calc", json=payload)
        assert r.status_code == 200
        data = r.json()
        assert data["cheques"] == []
        assert data["total_bruto"] == 0
        assert data["dias_medio"] == 0.0
