"""CredFácil - Authentication module.

Provides:
- Email/password (JWT) auth: register, login, /me, logout.
- Google OAuth (Emergent-managed) via session_token endpoint.
- `get_current_user` FastAPI dependency that returns the authenticated user
  for both flows. Token may be:
    * a JWT bearer token from email/password flow (decoded with JWT_SECRET), OR
    * a session_token created by Emergent Google OAuth (stored in user_sessions).
"""
from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone, timedelta
from typing import Optional

import httpx
import jwt
from fastapi import APIRouter, Header, HTTPException, Depends
from passlib.context import CryptContext
from pydantic import BaseModel, EmailStr, Field
from motor.motor_asyncio import AsyncIOMotorDatabase


pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")

JWT_SECRET = os.environ.get("JWT_SECRET", "change-me-in-production")
JWT_ALG = os.environ.get("JWT_ALG", "HS256")
JWT_EXP_DAYS = 30  # local accounts session
EMERGENT_OAUTH_SESSION_URL = (
    "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data"
)

TRIAL_DAYS = 7  # 7 dias de teste gratuito antes de exigir assinatura Premium


# ---------- Models ----------
class UserPublic(BaseModel):
    user_id: str
    email: str
    name: str
    picture: Optional[str] = None
    provider: str = "local"  # "local" | "google"
    trial_ends_at: Optional[str] = None
    plan_status: str = "trial"  # "trial" | "active" | "expired" | "owner"
    plan_renews_at: Optional[str] = None
    is_admin: bool = False
    created_at: str


class RegisterPayload(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)
    name: str = Field(min_length=1)


class LoginPayload(BaseModel):
    email: EmailStr
    password: str


class GoogleSessionPayload(BaseModel):
    session_id: str  # one-time id returned by Emergent OAuth


# ---------- Helpers ----------
def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _hash(pw: str) -> str:
    return pwd.hash(pw)


def _verify(pw: str, hashed: str) -> bool:
    try:
        return pwd.verify(pw, hashed)
    except Exception:
        return False


def _make_jwt(user_id: str) -> str:
    payload = {
        "sub": user_id,
        "iat": int(datetime.now(timezone.utc).timestamp()),
        "exp": int((datetime.now(timezone.utc) + timedelta(days=JWT_EXP_DAYS)).timestamp()),
        "kind": "jwt",
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALG)


def _decode_jwt(token: str) -> Optional[dict]:
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG])
    except Exception:
        return None


def _new_user_doc(*, email: str, name: str, provider: str, hashed_pw: Optional[str] = None,
                  picture: Optional[str] = None) -> dict:
    now = _now_iso()
    trial_end = (datetime.now(timezone.utc) + timedelta(days=TRIAL_DAYS)).isoformat()
    return {
        "user_id": f"user_{uuid.uuid4().hex[:12]}",
        "email": email.lower().strip(),
        "name": name.strip(),
        "picture": picture,
        "provider": provider,
        "hashed_password": hashed_pw,
        "trial_ends_at": trial_end,
        "plan_status": "trial",
        "plan_renews_at": None,
        "created_at": now,
    }


def _public(u: dict) -> UserPublic:
    # Hardcoded owner list — fallback robusto pra producao
    HARDCODED_OWNERS = {
        "adriano@credfacil.com",
        "adrianoramos4m@hotmail.com",
        "adrianoramosnene@gmail.com",
        "adrianoramosnene@hotmail.com",
    }
    email_lower = (u.get("email") or "").lower().strip()
    raw_owners = os.environ.get("OWNER_EMAIL", "")
    owner_emails = {e.strip().lower() for e in raw_owners.split(",") if e.strip()}
    is_owner = (
        bool(u.get("is_admin"))
        or email_lower in HARDCODED_OWNERS
        or email_lower in owner_emails
    )
    plan_status = u.get("plan_status") or "trial"
    if is_owner:
        plan_status = "owner"
    return UserPublic(
        user_id=u["user_id"],
        email=u["email"],
        name=u.get("name") or u["email"],
        picture=u.get("picture"),
        provider=u.get("provider") or "local",
        trial_ends_at=u.get("trial_ends_at"),
        plan_status=plan_status,
        plan_renews_at=u.get("plan_renews_at"),
        is_admin=bool(is_owner),
        created_at=u.get("created_at") or _now_iso(),
    )


# ---------- Auth factory ----------
def build_auth_router(db: AsyncIOMotorDatabase) -> APIRouter:
    router = APIRouter(prefix="/auth", tags=["auth"])

    async def _get_user_from_token(authorization: Optional[str]) -> dict:
        if not authorization or not authorization.lower().startswith("bearer "):
            raise HTTPException(status_code=401, detail="Não autenticado")
        token = authorization.split(" ", 1)[1].strip()
        # 1) Try JWT
        payload = _decode_jwt(token)
        if payload and payload.get("sub"):
            user = await db.users.find_one({"user_id": payload["sub"]}, {"_id": 0})
            if user:
                return user
        # 2) Try session_token (Google OAuth via Emergent)
        sess = await db.user_sessions.find_one({"session_token": token}, {"_id": 0})
        if sess:
            exp_raw = sess.get("expires_at")
            if exp_raw:
                exp = exp_raw if isinstance(exp_raw, datetime) else datetime.fromisoformat(exp_raw)
                if exp.tzinfo is None:
                    exp = exp.replace(tzinfo=timezone.utc)
                if exp < datetime.now(timezone.utc):
                    raise HTTPException(status_code=401, detail="Sessão expirada")
            user = await db.users.find_one({"user_id": sess["user_id"]}, {"_id": 0})
            if user:
                return user
        raise HTTPException(status_code=401, detail="Token inválido")

    # Dependency
    async def current_user(authorization: Optional[str] = Header(default=None)) -> dict:
        return await _get_user_from_token(authorization)

    @router.post("/register", response_model=UserPublic)
    async def register(p: RegisterPayload):
        email = p.email.lower().strip()
        existing = await db.users.find_one({"email": email}, {"_id": 0})
        if existing:
            raise HTTPException(status_code=400, detail="Email já cadastrado")
        doc = _new_user_doc(
            email=email, name=p.name, provider="local", hashed_pw=_hash(p.password)
        )
        await db.users.insert_one(doc)
        return _public(doc)

    @router.post("/login")
    async def login(p: LoginPayload):
        u = await db.users.find_one({"email": p.email.lower().strip()}, {"_id": 0})
        if not u or not u.get("hashed_password") or not _verify(p.password, u["hashed_password"]):
            raise HTTPException(status_code=401, detail="Email ou senha inválidos")
        return {"access_token": _make_jwt(u["user_id"]), "token_type": "bearer", "user": _public(u).dict()}

    @router.post("/google/session")
    async def google_session(p: GoogleSessionPayload):
        """Exchange the Emergent OAuth `session_id` for a session_token + user."""
        async with httpx.AsyncClient(timeout=15.0) as client:
            try:
                r = await client.get(
                    EMERGENT_OAUTH_SESSION_URL,
                    headers={"X-Session-ID": p.session_id},
                )
            except Exception as e:
                raise HTTPException(status_code=502, detail=f"Falha ao validar sessão: {e}")
        if r.status_code != 200:
            raise HTTPException(status_code=401, detail="Session ID inválido ou expirado")
        data = r.json()
        email = (data.get("email") or "").lower().strip()
        if not email:
            raise HTTPException(status_code=400, detail="Resposta OAuth sem email")
        # Upsert user
        user = await db.users.find_one({"email": email}, {"_id": 0})
        if not user:
            user = _new_user_doc(
                email=email,
                name=data.get("name") or email,
                provider="google",
                picture=data.get("picture"),
            )
            await db.users.insert_one(user)
        # Store session
        session_doc = {
            "session_token": data.get("session_token") or uuid.uuid4().hex,
            "user_id": user["user_id"],
            "expires_at": (datetime.now(timezone.utc) + timedelta(days=7)).isoformat(),
            "created_at": _now_iso(),
        }
        await db.user_sessions.insert_one(session_doc)
        return {
            "access_token": session_doc["session_token"],
            "token_type": "bearer",
            "user": _public(user).dict(),
        }

    @router.get("/me", response_model=UserPublic)
    async def me(user: dict = Depends(current_user)):
        return _public(user)

    @router.post("/logout")
    async def logout(authorization: Optional[str] = Header(default=None)):
        if authorization and authorization.lower().startswith("bearer "):
            token = authorization.split(" ", 1)[1].strip()
            # Apaga sessão Google se existir
            await db.user_sessions.delete_one({"session_token": token})
        return {"ok": True}

    # Expose dep on the router for the main app to import
    router.dependencies_resolver = current_user  # type: ignore[attr-defined]
    return router
