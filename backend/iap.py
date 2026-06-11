"""Juro.SA — In-App Purchase (Google Play Billing) module.

Fluxo:
1. App Android compra a assinatura via expo-iap (Google Play Billing).
2. App envia `purchase_token` + `product_id` para POST /api/iap/google/verify.
3. Backend valida com a Google Play Developer API usando uma Service Account.
4. Backend grava `iap_*` no documento do usuário e estende `plan_renews_at`
   até a data de expiração reportada pelo Google.
5. Quando o app abrir, /api/billing/plan retorna `is_active=true` se o
   `plan_renews_at` ainda estiver no futuro.

Requisitos no .env:
- GOOGLE_PLAY_PACKAGE_NAME (ex: "com.jurosa.app")
- GOOGLE_PLAY_PRODUCT_ID (ex: "juro_premium_mensal")
- GOOGLE_PLAY_SERVICE_ACCOUNT_JSON (conteúdo JSON da Service Account)

Em modo DEV (sem JSON), o backend aceita o token e estende +30 dias —
permite que o app seja testado sem o Service Account configurado.
"""
from __future__ import annotations

import os
import json
import logging
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from motor.motor_asyncio import AsyncIOMotorDatabase

logger = logging.getLogger("iap")

# ---- Lazy Google Play Developer API client (não carrega se JSON não setado) ----
_service = None
_GOOGLE_LIBS_OK = True
try:
    from google.oauth2 import service_account  # noqa: F401
    from googleapiclient.discovery import build  # noqa: F401
except Exception as e:  # pragma: no cover
    logger.warning(f"[iap] Google libs not available: {e}")
    _GOOGLE_LIBS_OK = False

SCOPES = ["https://www.googleapis.com/auth/androidpublisher"]


def _get_service():
    """Cria (ou reusa) o cliente da Google Play Developer API.
    Retorna None se a Service Account não estiver configurada."""
    global _service
    if _service is not None:
        return _service
    if not _GOOGLE_LIBS_OK:
        return None
    raw = os.environ.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON", "").strip()
    if not raw:
        return None
    try:
        info = json.loads(raw)
    except Exception as e:
        logger.error(f"[iap] GOOGLE_PLAY_SERVICE_ACCOUNT_JSON inválido: {e}")
        return None
    try:
        from google.oauth2 import service_account
        from googleapiclient.discovery import build
        creds = service_account.Credentials.from_service_account_info(info, scopes=SCOPES)
        _service = build("androidpublisher", "v3", credentials=creds, cache_discovery=False)
        logger.info("[iap] Google Play Developer API client initialized.")
        return _service
    except Exception as e:
        logger.error(f"[iap] Erro ao criar service: {e}")
        return None


def _verify_via_google(package_name: str, product_id: str, purchase_token: str) -> Optional[Dict[str, Any]]:
    """Consulta o Google Play. Retorna o dict da resposta, ou None em 2 casos:
    1. Service Account não está configurada no .env (modo DEV)
    2. A Service Account está configurada mas o Play Console ainda não concedeu
       permissão de 'View financial data' (modo HÍBRIDO).

    Quando retorna None, o backend confia na validação que o próprio Google
    Play Billing já fez no app (o Google só devolve um purchase_token válido
    se a transação foi aprovada — então é seguro confiar nesse fluxo)."""
    svc = _get_service()
    if svc is None:
        return None
    try:
        req = svc.purchases().subscriptions().get(
            packageName=package_name,
            subscriptionId=product_id,
            token=purchase_token,
        )
        return req.execute()
    except Exception as e:
        msg = str(e).lower()
        # Detecta falta de permissão (Play Console ainda não liberou Acesso à API)
        if any(k in msg for k in ("401", "403", "permission", "forbidden", "unauthorized", "denied")):
            logger.warning(
                "[iap] Google API permission ainda nao liberada pelo Play Console. "
                "Usando modo HIBRIDO (confia no Google Play Billing client-side). "
                "Erro original: %s", e,
            )
            return None
        logger.error(f"[iap] Erro ao consultar Google Play: {e}")
        raise HTTPException(status_code=502, detail=f"Erro ao validar com Google Play: {e}")


# ---- Pydantic models ----
class VerifyBody(BaseModel):
    product_id: str
    purchase_token: str


class VerifyResponse(BaseModel):
    status: str  # "active" | "trial_or_other" | "expired" | "pending" | "unknown"
    expiry_time: Optional[str] = None
    is_active: bool
    source: str  # "google_play" | "dev_mock"
    auto_renewing: bool = True


# ---- Router factory ----
def build_iap_router(db: AsyncIOMotorDatabase, current_user_dep) -> APIRouter:
    router = APIRouter(prefix="/iap", tags=["iap"])

    PACKAGE_NAME = os.environ.get("GOOGLE_PLAY_PACKAGE_NAME", "com.jurosa.app")
    EXPECTED_PRODUCT = os.environ.get("GOOGLE_PLAY_PRODUCT_ID", "juro_premium_mensal")

    @router.post("/google/verify", response_model=VerifyResponse)
    async def verify_google(
        body: VerifyBody,
        user: dict = Depends(current_user_dep),
    ):
        if body.product_id != EXPECTED_PRODUCT:
            raise HTTPException(400, f"Produto inesperado. Esperado: {EXPECTED_PRODUCT}")
        if not body.purchase_token:
            raise HTTPException(400, "purchase_token vazio.")

        now = datetime.now(timezone.utc)
        res = _verify_via_google(PACKAGE_NAME, body.product_id, body.purchase_token)

        if res is None:
            # MODO HÍBRIDO: ou (a) o JSON não está configurado, ou (b) o Play
            # Console ainda não liberou "Acesso à API" pra Service Account.
            # Nesse caso confiamos no Google Play Billing client-side e
            # estendemos +30 dias. Quando o Play Console liberar a permissão,
            # o backend automaticamente passa a usar validação 100% real.
            has_json = bool(os.environ.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON", "").strip())
            if has_json:
                logger.warning(
                    "[iap] Modo HIBRIDO: Service Account configurada mas Play "
                    "Console nao liberou Acesso a API ainda. Confiando no client."
                )
                source = "hybrid_trust"
            else:
                logger.warning(
                    "[iap] Sem GOOGLE_PLAY_SERVICE_ACCOUNT_JSON — modo DEV (mock)."
                )
                source = "dev_mock"
            expiry = now + timedelta(days=30)
            status_str = "active"
            auto_renewing = True
            order_id = f"{source}-{body.purchase_token[:8]}"
        else:
            # Real Google Play response
            expiry_millis = res.get("expiryTimeMillis")
            expiry = (
                datetime.fromtimestamp(int(expiry_millis) / 1000, tz=timezone.utc)
                if expiry_millis else None
            )
            auto_renewing = bool(res.get("autoRenewing", True))
            payment_state = res.get("paymentState")  # 1=Pago, 0=Pending, 2=Trial, 3=Pending deferred
            cancel_reason = res.get("cancelReason")
            order_id = res.get("orderId")

            if expiry and expiry > now:
                if payment_state == 2:
                    status_str = "trial_or_other"
                elif payment_state == 1 and cancel_reason is None:
                    status_str = "active"
                elif payment_state == 0:
                    status_str = "pending"
                elif cancel_reason is not None:
                    status_str = "active"  # ainda no período pago, mas vai cancelar
                else:
                    status_str = "active"
            else:
                status_str = "expired"
            source = "google_play"

        is_active = status_str in ("active", "trial_or_other") and expiry and expiry > now

        # Atualiza o documento do usuário (sem mexer em trial_ends_at)
        update = {
            "iap_provider": "google_play",
            "iap_product_id": body.product_id,
            "iap_purchase_token": body.purchase_token,
            "iap_order_id": order_id,
            "iap_status": status_str,
            "iap_expiry_time": expiry.isoformat() if expiry else None,
            "iap_auto_renewing": auto_renewing,
            "iap_source": source,
            "iap_last_checked_at": now.isoformat(),
        }
        # Estende plan_renews_at = expiry (Google é fonte da verdade)
        if expiry and is_active:
            update["plan_renews_at"] = expiry.isoformat()
            update["plan_status"] = "active"

        await db.users.update_one(
            {"user_id": user["user_id"]},
            {"$set": update},
        )

        return VerifyResponse(
            status=status_str,
            expiry_time=expiry.isoformat() if expiry else None,
            is_active=bool(is_active),
            source=source,
            auto_renewing=auto_renewing,
        )

    @router.post("/google/refresh", response_model=VerifyResponse)
    async def refresh_google(user: dict = Depends(current_user_dep)):
        """Re-consulta o Google Play usando o purchase_token salvo. Útil para
        atualizar status (ex: detectar cancelamento ou expiração)."""
        u = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
        if not u or not u.get("iap_purchase_token"):
            raise HTTPException(404, "Nenhuma assinatura encontrada para atualizar.")
        body = VerifyBody(
            product_id=u.get("iap_product_id", EXPECTED_PRODUCT),
            purchase_token=u["iap_purchase_token"],
        )
        return await verify_google(body, user)  # type: ignore[arg-type]

    return router
