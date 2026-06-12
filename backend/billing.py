"""CredFácil - Billing module (Pix manual / SaaS).

Workflow:
1. Cliente do app pede "Renovar Plano" -> backend cria um Payment(pendente) com
   um BR Code (Pix Copia-e-Cola) gerado dinamicamente para o valor mensal.
2. Cliente paga via Pix no banco dele para a chave do dono do app (Adriano).
3. Dono do app abre o painel admin, vê os pagamentos pendentes e marca como
   "Confirmado" -> isso estende `users.plan_renews_at` por 30 dias e altera
   `plan_status` para "active".

Tudo simples e manual — sem gateway / webhook / API externa.
"""
from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone, timedelta
from typing import Optional, List

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from motor.motor_asyncio import AsyncIOMotorDatabase


PIX_CHAVE = os.environ.get("PIX_CHAVE", "")
PIX_NOME = os.environ.get("PIX_NOME", "CredFacil")
PIX_CIDADE = os.environ.get("PIX_CIDADE", "Brasil")
PLAN_PRECO = float(os.environ.get("PLAN_PRECO", "49.99"))
PLAN_DURACAO_DIAS = int(os.environ.get("PLAN_DURACAO_DIAS", "30"))
OWNER_EMAIL = os.environ.get("OWNER_EMAIL", "").lower().strip()


# ---------- BR Code (Pix EMV) generator ----------
def _crc16(payload: str) -> str:
    """CRC16-CCITT (poly 0x1021, init 0xFFFF) — used by Pix BR Code."""
    crc = 0xFFFF
    for ch in payload.encode("utf-8"):
        crc ^= ch << 8
        for _ in range(8):
            crc = (crc << 1) ^ 0x1021 if (crc & 0x8000) else crc << 1
            crc &= 0xFFFF
    return f"{crc:04X}"


def _tlv(tag: str, value: str) -> str:
    return f"{tag}{len(value):02d}{value}"


def _sanitize(s: str, maxlen: int = 25) -> str:
    """Remove non-ASCII chars and truncate (Pix accepts only ASCII).
    Replaces accented chars with their unaccented version when possible."""
    import unicodedata
    nf = unicodedata.normalize("NFKD", s).encode("ASCII", "ignore").decode("ASCII")
    return nf.strip()[:maxlen] or "PAGAMENTO"


def gerar_brcode(*, chave: str, nome: str, cidade: str, valor: float, txid: str) -> str:
    """Generate a Pix BR Code (copia-e-cola) string."""
    nome = _sanitize(nome, 25)
    cidade = _sanitize(cidade, 15)
    txid = _sanitize(txid.replace("-", ""), 25) or "***"
    # Merchant Account Information (ID 26)
    mai = _tlv("00", "BR.GOV.BCB.PIX") + _tlv("01", chave)
    payload = ""
    payload += _tlv("00", "01")               # Payload Format Indicator
    payload += _tlv("26", mai)                # Merchant Account Info (Pix)
    payload += _tlv("52", "0000")             # MCC
    payload += _tlv("53", "986")              # Moeda BRL
    if valor > 0:
        payload += _tlv("54", f"{valor:.2f}")
    payload += _tlv("58", "BR")               # Country
    payload += _tlv("59", nome)               # Beneficiário
    payload += _tlv("60", cidade)             # Cidade
    payload += _tlv("62", _tlv("05", txid))   # Additional Data — txid
    payload += "6304"                          # CRC placeholder
    crc = _crc16(payload)
    return payload + crc


# ---------- Models ----------
class PaymentPublic(BaseModel):
    id: str
    user_id: str
    user_email: str
    user_name: str
    valor: float
    status: str  # "pendente" | "confirmado" | "cancelado"
    pix_chave: str
    pix_nome: str
    pix_brcode: str
    txid: str
    created_at: str
    confirmed_at: Optional[str] = None
    expires_at: Optional[str] = None  # vencimento do plano resultante


class PlanInfo(BaseModel):
    plan_status: str
    trial_ends_at: Optional[str] = None
    plan_renews_at: Optional[str] = None
    days_left: int
    is_active: bool
    preco: float
    pix_chave: str
    pix_nome: str


# ---------- Router factory ----------
def build_billing_router(db: AsyncIOMotorDatabase, current_user_dep) -> APIRouter:
    router = APIRouter(prefix="/billing", tags=["billing"])

    def _calc_status(user: dict) -> dict:
        """Returns dict with plan_status, days_left, is_active."""
        now = datetime.now(timezone.utc)
        trial_end = user.get("trial_ends_at")
        renews = user.get("plan_renews_at")
        # Sort out which "expires" date matters
        active_until: Optional[datetime] = None
        if renews:
            try:
                d = datetime.fromisoformat(renews)
                if d.tzinfo is None:
                    d = d.replace(tzinfo=timezone.utc)
                active_until = d
            except Exception:
                pass
        elif trial_end:
            try:
                d = datetime.fromisoformat(trial_end)
                if d.tzinfo is None:
                    d = d.replace(tzinfo=timezone.utc)
                active_until = d
            except Exception:
                pass
        if active_until is None:
            return {"plan_status": "expired", "days_left": 0, "is_active": False}
        days_left = max(0, (active_until - now).days + (1 if (active_until - now).seconds > 0 else 0))
        is_active = active_until > now
        if not is_active:
            status_ = "expired"
        elif renews:
            status_ = "active"
        else:
            status_ = "trial"
        return {"plan_status": status_, "days_left": days_left, "is_active": is_active}

    @router.get("/plan", response_model=PlanInfo)
    async def plan_info(user: dict = Depends(current_user_dep)):
        # Owner/admin sempre liberado
        if _is_owner_user(user):
            return PlanInfo(
                plan_status="owner",
                trial_ends_at=None,
                plan_renews_at=None,
                days_left=9999,
                is_active=True,
                preco=PLAN_PRECO,
                pix_chave=PIX_CHAVE,
                pix_nome=PIX_NOME,
            )
        st = _calc_status(user)
        # Persist current status so dashboard / guards reflect reality
        if st["plan_status"] != user.get("plan_status"):
            await db.users.update_one(
                {"user_id": user["user_id"]}, {"$set": {"plan_status": st["plan_status"]}}
            )
        return PlanInfo(
            plan_status=st["plan_status"],
            trial_ends_at=user.get("trial_ends_at"),
            plan_renews_at=user.get("plan_renews_at"),
            days_left=st["days_left"],
            is_active=st["is_active"],
            preco=PLAN_PRECO,
            pix_chave=PIX_CHAVE,
            pix_nome=PIX_NOME,
        )

    @router.post("/criar-pix", response_model=PaymentPublic)
    async def criar_pix(user: dict = Depends(current_user_dep)):
        if not PIX_CHAVE:
            raise HTTPException(500, "Chave Pix do dono do app não configurada.")
        # Reuse latest pending payment for the user (avoid duplicates within minutes)
        existing = await db.payments.find_one(
            {"user_id": user["user_id"], "status": "pendente"}, {"_id": 0}
        )
        if existing:
            return PaymentPublic(**existing)

        pid = str(uuid.uuid4())
        txid = pid.replace("-", "")[:25]
        brcode = gerar_brcode(
            chave=PIX_CHAVE, nome=PIX_NOME, cidade=PIX_CIDADE,
            valor=PLAN_PRECO, txid=txid,
        )
        doc = {
            "id": pid,
            "user_id": user["user_id"],
            "user_email": user.get("email", ""),
            "user_name": user.get("name", ""),
            "valor": PLAN_PRECO,
            "status": "pendente",
            "pix_chave": PIX_CHAVE,
            "pix_nome": PIX_NOME,
            "pix_brcode": brcode,
            "txid": txid,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "confirmed_at": None,
            "expires_at": None,
        }
        await db.payments.insert_one(doc)
        return PaymentPublic(**doc)

    @router.get("/meus-pagamentos", response_model=List[PaymentPublic])
    async def meus_pagamentos(user: dict = Depends(current_user_dep)):
        rows = (
            await db.payments.find({"user_id": user["user_id"]}, {"_id": 0})
            .sort("created_at", -1)
            .to_list(100)
        )
        return [PaymentPublic(**r) for r in rows]

    # ===== ADMIN endpoints (only the owner Pix-CPF user can use) =====
    def _is_admin(u: dict) -> bool:
        return _is_owner_user(u)

    @router.get("/admin/pagamentos")
    async def admin_lista_pagamentos(user: dict = Depends(current_user_dep)):
        if not _is_admin(user):
            raise HTTPException(403, "Apenas o administrador.")
        rows = (
            await db.payments.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
        )
        return rows

    @router.post("/admin/confirmar/{pid}", response_model=PaymentPublic)
    async def admin_confirmar(pid: str, user: dict = Depends(current_user_dep)):
        if not _is_admin(user):
            raise HTTPException(403, "Apenas o administrador.")
        pay = await db.payments.find_one({"id": pid}, {"_id": 0})
        if not pay:
            raise HTTPException(404, "Pagamento não encontrado")
        if pay["status"] == "confirmado":
            return PaymentPublic(**pay)
        # Activate / extend user plan by PLAN_DURACAO_DIAS from today (or from
        # current plan_renews_at if it's still in the future).
        target_user = await db.users.find_one({"user_id": pay["user_id"]}, {"_id": 0})
        now = datetime.now(timezone.utc)
        base = now
        existing_renew = target_user.get("plan_renews_at") if target_user else None
        if existing_renew:
            try:
                d = datetime.fromisoformat(existing_renew)
                if d.tzinfo is None:
                    d = d.replace(tzinfo=timezone.utc)
                if d > now:
                    base = d
            except Exception:
                pass
        new_renews = base + timedelta(days=PLAN_DURACAO_DIAS)
        await db.users.update_one(
            {"user_id": pay["user_id"]},
            {"$set": {"plan_renews_at": new_renews.isoformat(), "plan_status": "active"}},
        )
        await db.payments.update_one(
            {"id": pid},
            {"$set": {
                "status": "confirmado",
                "confirmed_at": now.isoformat(),
                "expires_at": new_renews.isoformat(),
            }},
        )
        pay.update({
            "status": "confirmado",
            "confirmed_at": now.isoformat(),
            "expires_at": new_renews.isoformat(),
        })
        return PaymentPublic(**pay)

    @router.post("/admin/cancelar/{pid}")
    async def admin_cancelar(pid: str, user: dict = Depends(current_user_dep)):
        if not _is_admin(user):
            raise HTTPException(403, "Apenas o administrador.")
        r = await db.payments.update_one(
            {"id": pid}, {"$set": {"status": "cancelado"}}
        )
        if r.matched_count == 0:
            raise HTTPException(404, "Não encontrado")
        return {"ok": True}

    @router.get("/admin/usuarios")
    async def admin_lista_usuarios(user: dict = Depends(current_user_dep)):
        if not _is_admin(user):
            raise HTTPException(403, "Apenas o administrador.")
        rows = await db.users.find({}, {"_id": 0, "hashed_password": 0}).to_list(500)
        return rows

    return router


# Helper: returns True if user can perform "create" actions (trial active OR paid plan OR admin)
def can_user_write(user: dict) -> bool:
    # Admin / dono do app sempre pode
    if _is_owner_user(user):
        return True
    now = datetime.now(timezone.utc)
    for k in ("plan_renews_at", "trial_ends_at"):
        v = user.get(k)
        if not v:
            continue
        try:
            d = datetime.fromisoformat(v)
            if d.tzinfo is None:
                d = d.replace(tzinfo=timezone.utc)
            if d > now:
                return True
        except Exception:
            continue
    return False


def _is_owner_user(u: dict) -> bool:
    """Returns True if user is the app owner (matches any email in OWNER_EMAIL list or is_admin flag).

    OWNER_EMAIL accepts a comma-separated list of emails, all treated as lifetime/vitalício.

    Hardcoded fallback: garante que os emails do proprietario funcionem
    mesmo se o .env nao for carregado corretamente em producao.
    """
    if u.get("is_admin"):
        return True
    email = (u.get("email") or "").lower().strip()
    if not email:
        return False
    # Hardcoded owner list — fallback robusto pra producao
    HARDCODED_OWNERS = {
        "adriano@credfacil.com",
        "adrianoramos4m@hotmail.com",
        "adrianoramosnene@gmail.com",
        "adrianoramosnene@hotmail.com",
    }
    if email in HARDCODED_OWNERS:
        return True
    # Tambem aceita .env override (pra adicionar novos owners no futuro)
    raw = os.environ.get("OWNER_EMAIL", "")
    if not raw:
        return False
    owners = {e.strip().lower() for e in raw.split(",") if e.strip()}
    return email in owners


def is_owner_user(u: dict) -> bool:
    """Public wrapper."""
    return _is_owner_user(u)
