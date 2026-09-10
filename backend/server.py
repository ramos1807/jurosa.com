from fastapi import FastAPI, APIRouter, HTTPException, Depends, Header
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
import httpx
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional, Literal
import uuid
from datetime import datetime, timezone, date, timedelta
try:
    from zoneinfo import ZoneInfo
    TZ_BR = ZoneInfo("America/Sao_Paulo")
except Exception:  # fallback se tzdata não estiver disponível
    TZ_BR = timezone(timedelta(hours=-3))


def _today_br() -> date:
    """Retorna a data corrente no fuso de Brasília (UTC-3).

    A 'virada do dia' do app acontece à meia-noite no horário de Brasília,
    não à meia-noite UTC. Use sempre esta função para comparar vencimentos,
    calcular dias de atraso e marcar `data` em operações que correspondem
    ao 'dia de hoje' para o usuário."""
    return datetime.now(TZ_BR).date()


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Local import after db is defined
from auth import build_auth_router  # noqa: E402

PUSH_BASE_URL = "https://integrations.emergentagent.com"
PUSH_KEY = os.environ.get("EMERGENT_PUSH_KEY", "placeholder")
_push_client = httpx.AsyncClient(
    base_url=PUSH_BASE_URL,
    headers={"X-Push-Key": PUSH_KEY},
    timeout=10.0,
)

app = FastAPI()
api_router = APIRouter(prefix="/api")


# ==============================================================================
# Public downloads (site build for Netlify Drop / Vercel)
# ==============================================================================
@api_router.get("/download/jurosa-web.zip")
async def download_jurosa_web_zip():
    """Serve the Expo Web build zip so the user can download and drop on Netlify."""
    from fastapi.responses import FileResponse
    zip_path = "/app/backend/downloads_jurosa-web.zip"
    if not os.path.exists(zip_path):
        raise HTTPException(status_code=404, detail="Build zip not found. Ask the developer to rebuild.")
    return FileResponse(
        zip_path,
        media_type="application/zip",
        filename="jurosa-web-build.zip",
    )

auth_router = build_auth_router(db)
api_router.include_router(auth_router)

# Authenticated dependency reused everywhere below.
current_user = auth_router.dependencies_resolver  # type: ignore[attr-defined]

# Multi-tenant context: stores current request's user_id so the DB wrapper below
# can transparently inject `user_id` into every query/insert.
from contextvars import ContextVar  # noqa: E402
_current_uid: ContextVar[Optional[str]] = ContextVar("_current_uid", default=None)


async def _resolve_and_set_user(user: dict = Depends(current_user)) -> dict:
    _current_uid.set(user["user_id"])
    return user


def _uid(u: dict) -> str:
    return u["user_id"]


# Billing router (Pix manual + plan info) — needs current_user dependency
from billing import build_billing_router, can_user_write  # noqa: E402
billing_router = build_billing_router(db, current_user)
api_router.include_router(billing_router)

# IAP router (Google Play in-app subscription)
from iap import build_iap_router  # noqa: E402
iap_router = build_iap_router(db, current_user)
api_router.include_router(iap_router)


def _ensure_write(u: dict):
    """Bloqueia ações de escrita quando o plano expirou (trial OU pago).
    Modo só leitura — usuário pode visualizar tudo mas não pode criar/editar.

    ⚠️ FREE MODE: enquanto BILLING_ENABLED=false no .env, todos os usuários
    podem escrever sem restrição (modo de teste/free)."""
    if os.environ.get("BILLING_ENABLED", "false").lower() not in ("true", "1", "yes"):
        return
    if not can_user_write(u):
        raise HTTPException(
            status_code=402,
            detail="Seu período de teste expirou. Renove o plano para continuar criando.",
        )


async def _require_can_write(u: dict = Depends(_resolve_and_set_user)) -> dict:
    """Dependency para rotas Premium-gated. Resolve o usuário e valida que
    pode escrever (não está com trial expirado e sem assinatura ativa).
    Retorna 402 com detail amigável se bloqueado."""
    _ensure_write(u)
    return u


# ===== Tenant-aware DB wrapper =====
# Wraps tenant collections so reads/updates always filter by user_id, and
# inserts always carry user_id. Auth/billing collections pass through untouched.
class _TenantCol:
    def __init__(self, real):
        self._real = real

    def _inject(self, q):
        uid = _current_uid.get()
        if uid is None:
            return q
        if q is None:
            return {"user_id": uid}
        if isinstance(q, dict):
            if "user_id" in q:
                return q
            return {**q, "user_id": uid}
        return q

    def find(self, q=None, *a, **kw):
        return self._real.find(self._inject(q or {}), *a, **kw)

    def aggregate(self, pipeline, *a, **kw):
        uid = _current_uid.get()
        if uid and isinstance(pipeline, list):
            pipeline = [{"$match": {"user_id": uid}}, *pipeline]
        return self._real.aggregate(pipeline, *a, **kw)

    async def find_one(self, q=None, *a, **kw):
        return await self._real.find_one(self._inject(q or {}), *a, **kw)

    async def count_documents(self, q=None, *a, **kw):
        return await self._real.count_documents(self._inject(q or {}), *a, **kw)

    async def update_one(self, q, *a, **kw):
        return await self._real.update_one(self._inject(q or {}), *a, **kw)

    async def update_many(self, q, *a, **kw):
        return await self._real.update_many(self._inject(q or {}), *a, **kw)

    async def delete_one(self, q, *a, **kw):
        return await self._real.delete_one(self._inject(q or {}), *a, **kw)

    async def delete_many(self, q, *a, **kw):
        return await self._real.delete_many(self._inject(q or {}), *a, **kw)

    async def insert_one(self, doc, *a, **kw):
        uid = _current_uid.get()
        if uid and isinstance(doc, dict) and "user_id" not in doc:
            doc = {**doc, "user_id": uid}
        return await self._real.insert_one(doc, *a, **kw)

    async def insert_many(self, docs, *a, **kw):
        uid = _current_uid.get()
        if uid:
            docs = [
                ({**d, "user_id": uid} if isinstance(d, dict) and "user_id" not in d else d)
                for d in docs
            ]
        return await self._real.insert_many(docs, *a, **kw)


_raw_db = db


class _DBProxy:
    _TENANT = {"clients", "operations", "emprestimos", "movimentos", "notas"}

    def __getattr__(self, name):
        # avoid infinite recursion on internal attrs
        if name.startswith("_"):
            raise AttributeError(name)
        col = getattr(_raw_db, name)
        if name in self._TENANT:
            return _TenantCol(col)
        return col

    def __getitem__(self, name):
        return self.__getattr__(name)


db = _DBProxy()  # type: ignore[assignment]

# All endpoints below this point are tenant-aware: they require auth and
# implicitly filter their queries by user_id via the proxy + ContextVar.
protected_router = APIRouter(dependencies=[Depends(_resolve_and_set_user)])

# ---------- Models ----------
class Client(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    nome: str
    cpf: Optional[str] = ""
    telefone: Optional[str] = ""
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class ClientCreate(BaseModel):
    nome: str
    cpf: Optional[str] = ""
    telefone: Optional[str] = ""


class Cheque(BaseModel):
    numero: Optional[str] = ""
    banco: Optional[str] = ""
    observacao: Optional[str] = ""
    valor: float
    vencimento: str  # ISO YYYY-MM-DD
    dias: int = 0
    juros: float = 0.0
    liquido: float = 0.0
    recebido: bool = False
    data_recebimento: Optional[str] = None
    juros_pago: float = 0.0
    juros_pendente: float = 0.0  # Juros acumulados via rolagem "pagar no final" (não entraram no caixa ainda)
    data_juros_inicio: Optional[str] = None
    juros_pagamentos: Optional[List[dict]] = None
    amortizacoes: Optional[List[dict]] = None
    quitado_antecipado: Optional[bool] = False
    desconto_antecipacao: Optional[float] = None


class OperacaoCreate(BaseModel):
    client_id: Optional[str] = None
    client_name: Optional[str] = ""
    cheques: List[Cheque]
    tipo_juros: Literal["simples", "composto"] = "simples"
    taxa: float
    periodo_taxa: Literal["mensal", "diaria"] = "mensal"
    data_operacao: Optional[str] = None
    despesa: Optional[float] = 0.0
    observacoes: Optional[str] = ""


class Operacao(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    client_id: Optional[str] = None
    client_name: Optional[str] = ""
    cheques: List[Cheque]
    tipo_juros: str
    taxa: float
    periodo_taxa: str
    data_operacao: str
    despesa: float = 0.0
    observacoes: Optional[str] = ""
    total_bruto: float       # soma face value (sem juros)
    total_juros: float       # juros descontados
    total_liquido: float     # bruto - juros (entregue ao cliente)
    dias_medio: float
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class EmprestimoCreate(BaseModel):
    client_id: Optional[str] = None
    client_name: Optional[str] = ""
    valor_principal: float
    taxa: float
    periodo_taxa: Literal["mensal", "diaria"] = "mensal"
    tipo_juros: Literal["simples", "composto"] = "simples"
    data_emprestimo: Optional[str] = None  # YYYY-MM-DD
    prazo_dias: int
    despesa: Optional[float] = 0.0
    observacoes: Optional[str] = ""


class Emprestimo(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    client_id: Optional[str] = None
    client_name: Optional[str] = ""
    valor_principal: float
    taxa: float
    periodo_taxa: str
    tipo_juros: str
    data_emprestimo: str
    prazo_dias: int
    data_vencimento: str
    juros_total: float
    valor_total: float
    despesa: float = 0.0
    observacoes: Optional[str] = ""
    status: Literal["aberto", "quitado"] = "aberto"
    data_quitacao: Optional[str] = None
    juros_pago: float = 0.0
    juros_pendente: float = 0.0  # Juros acumulados via rolagem "pagar no final"
    juros_pagamentos: List[dict] = Field(default_factory=list)
    amortizacoes: List[dict] = Field(default_factory=list)
    data_juros_recebido: Optional[str] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# ---------- Helpers ----------
def _parse_date(s: str) -> date:
    try:
        return datetime.fromisoformat(s).date() if "T" in s else datetime.strptime(s, "%Y-%m-%d").date()
    except (ValueError, TypeError):
        return _today_br()


def calcular_juros(valor: float, dias: int, taxa: float, tipo_juros: str, periodo_taxa: str) -> float:
    if dias < 0:
        dias = 0
    if periodo_taxa == "mensal":
        i = taxa / 100.0
        if tipo_juros == "simples":
            juros = valor * i * (dias / 30.0)
        else:
            juros = valor * (((1 + i) ** (dias / 30.0)) - 1)
    else:
        i = taxa / 100.0
        if tipo_juros == "simples":
            juros = valor * i * dias
        else:
            juros = valor * (((1 + i) ** dias) - 1)
    return round(juros, 2)


# ---------- Routes ----------
@api_router.get("/")
async def root():
    return {"message": "CredFácil API"}


# Clients
@protected_router.post("/clients", response_model=Client)
async def create_client(payload: ClientCreate, _gate: dict = Depends(_require_can_write)):
    c = Client(**payload.dict())
    await db.clients.insert_one(c.dict())
    return c


@protected_router.get("/clients", response_model=List[Client])
async def list_clients():
    rows = await db.clients.find({}, {"_id": 0}).sort("nome", 1).to_list(1000)
    return [Client(**r) for r in rows]


@protected_router.delete("/clients/{client_id}")
async def delete_client(client_id: str):
    res = await db.clients.delete_one({"id": client_id})
    if res.deleted_count == 0:
        raise HTTPException(404, "Cliente não encontrado")
    return {"ok": True}


class ClientUpdate(BaseModel):
    nome: Optional[str] = None
    cpf: Optional[str] = None
    telefone: Optional[str] = None


@protected_router.patch("/clients/{client_id}", response_model=Client)
async def update_client(client_id: str, payload: ClientUpdate):
    cur = await db.clients.find_one({"id": client_id}, {"_id": 0})
    if not cur:
        raise HTTPException(404, "Cliente não encontrado")
    updates: dict = {}
    if payload.nome is not None and payload.nome.strip():
        updates["nome"] = payload.nome.strip()
    if payload.cpf is not None:
        updates["cpf"] = payload.cpf
    if payload.telefone is not None:
        updates["telefone"] = payload.telefone
    if updates:
        await db.clients.update_one({"id": client_id}, {"$set": updates})
        # Propaga client_name pra operacoes/emprestimos existentes
        if "nome" in updates:
            await db.operations.update_many(
                {"client_id": client_id},
                {"$set": {"client_name": updates["nome"]}},
            )
            await db.emprestimos.update_many(
                {"client_id": client_id},
                {"$set": {"client_name": updates["nome"]}},
            )
    new = await db.clients.find_one({"id": client_id}, {"_id": 0})
    return Client(**new)


# Operações (Troca de Cheques)
class CalcRequest(BaseModel):
    cheques: List[Cheque]
    tipo_juros: Literal["simples", "composto"] = "simples"
    taxa: float
    periodo_taxa: Literal["mensal", "diaria"] = "mensal"
    data_operacao: Optional[str] = None


@protected_router.post("/calc")
async def calc_preview(req: CalcRequest):
    base = _parse_date(req.data_operacao) if req.data_operacao else _today_br()
    cheques_out = []
    total_bruto = 0.0
    total_juros = 0.0
    total_dias_valor = 0.0
    for ch in req.cheques:
        venc = _parse_date(ch.vencimento)
        dias = max(0, (venc - base).days)
        juros = calcular_juros(ch.valor, dias, req.taxa, req.tipo_juros, req.periodo_taxa)
        liquido = round(ch.valor - juros, 2)
        out = ch.dict()
        out["dias"] = dias
        out["juros"] = juros
        out["liquido"] = liquido
        cheques_out.append(out)
        total_bruto += ch.valor
        total_juros += juros
        total_dias_valor += ch.valor * dias
    total_liquido = round(total_bruto - total_juros, 2)
    dias_medio = round(total_dias_valor / total_bruto, 1) if total_bruto > 0 else 0.0
    return {
        "cheques": cheques_out,
        "total_bruto": round(total_bruto, 2),
        "total_juros": round(total_juros, 2),
        "total_liquido": total_liquido,
        "dias_medio": dias_medio,
    }


@protected_router.post("/operations", response_model=Operacao)
async def create_operation(payload: OperacaoCreate, _gate: dict = Depends(_require_can_write)):
    base = _parse_date(payload.data_operacao) if payload.data_operacao else _today_br()
    enriched: List[Cheque] = []
    total_bruto = 0.0
    total_juros = 0.0
    total_dias_valor = 0.0
    for ch in payload.cheques:
        venc = _parse_date(ch.vencimento)
        dias = max(0, (venc - base).days)
        juros = calcular_juros(ch.valor, dias, payload.taxa, payload.tipo_juros, payload.periodo_taxa)
        liquido = round(ch.valor - juros, 2)
        enriched.append(Cheque(
            numero=ch.numero or "",
            banco=ch.banco or "",
            observacao=ch.observacao or "",
            valor=ch.valor,
            vencimento=ch.vencimento,
            dias=dias,
            juros=juros,
            liquido=liquido,
        ))
        total_bruto += ch.valor
        total_juros += juros
        total_dias_valor += ch.valor * dias

    total_liquido = round(total_bruto - total_juros, 2)
    dias_medio = round(total_dias_valor / total_bruto, 1) if total_bruto > 0 else 0.0

    op = Operacao(
        client_id=payload.client_id,
        client_name=payload.client_name or "",
        cheques=enriched,
        tipo_juros=payload.tipo_juros,
        taxa=payload.taxa,
        periodo_taxa=payload.periodo_taxa,
        data_operacao=base.isoformat(),
        despesa=round(payload.despesa or 0.0, 2),
        observacoes=payload.observacoes or "",
        total_bruto=round(total_bruto, 2),
        total_juros=round(total_juros, 2),
        total_liquido=total_liquido,
        dias_medio=dias_medio,
    )
    await db.operations.insert_one(op.dict())
    return op


@protected_router.get("/operations", response_model=List[Operacao])
async def list_operations():
    rows = await db.operations.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return [Operacao(**r) for r in rows]


@protected_router.patch("/operations/{op_id}", response_model=Operacao)
async def update_operation(op_id: str, payload: OperacaoCreate):
    """Edita operação inteira: cliente, taxa, despesa, observações, cheques (add/remove/editar).
    Preserva o estado de 'recebido' dos cheques quando possível (match por número+banco+valor)."""
    current = await db.operations.find_one({"id": op_id}, {"_id": 0})
    if not current:
        raise HTTPException(404, "Operação não encontrada")

    base = _parse_date(payload.data_operacao) if payload.data_operacao else _parse_date(current.get("data_operacao") or _today_br().isoformat())

    # Build index de cheques recebidos existentes (preservar estado)
    received_state = {}
    for old in current.get("cheques", []):
        if old.get("recebido"):
            key = (str(old.get("numero", "")), str(old.get("banco", "")), float(old.get("valor", 0)))
            received_state[key] = {
                "recebido": True,
                "data_recebimento": old.get("data_recebimento"),
                "juros_pago": old.get("juros_pago", 0),
                "data_juros_inicio": old.get("data_juros_inicio"),
            }

    enriched: List[Cheque] = []
    total_bruto = 0.0
    total_juros = 0.0
    total_dias_valor = 0.0
    for ch in payload.cheques:
        venc = _parse_date(ch.vencimento)
        dias = max(0, (venc - base).days)
        juros = calcular_juros(ch.valor, dias, payload.taxa, payload.tipo_juros, payload.periodo_taxa)
        liquido = round(ch.valor - juros, 2)

        new_cheque = Cheque(
            numero=ch.numero or "",
            banco=ch.banco or "",
            observacao=ch.observacao or "",
            valor=ch.valor,
            vencimento=ch.vencimento,
            dias=dias,
            juros=juros,
            liquido=liquido,
        )
        # Preserva recebido se bateu
        key = (str(ch.numero or ""), str(ch.banco or ""), float(ch.valor))
        if key in received_state:
            data = received_state.pop(key)
            new_cheque = new_cheque.copy(update=data)
        enriched.append(new_cheque)
        total_bruto += ch.valor
        total_juros += juros
        total_dias_valor += ch.valor * dias

    total_liquido = round(total_bruto - total_juros, 2)
    dias_medio = round(total_dias_valor / total_bruto, 1) if total_bruto > 0 else 0.0

    updates = {
        "client_id": payload.client_id,
        "client_name": payload.client_name or "",
        "cheques": [c.dict() for c in enriched],
        "tipo_juros": payload.tipo_juros,
        "taxa": payload.taxa,
        "periodo_taxa": payload.periodo_taxa,
        "data_operacao": base.isoformat(),
        "despesa": round(payload.despesa or 0.0, 2),
        "observacoes": payload.observacoes or "",
        "total_bruto": round(total_bruto, 2),
        "total_juros": round(total_juros, 2),
        "total_liquido": total_liquido,
        "dias_medio": dias_medio,
    }
    await db.operations.update_one({"id": op_id}, {"$set": updates})
    fresh = await db.operations.find_one({"id": op_id}, {"_id": 0})
    return Operacao(**fresh)


@protected_router.get("/operations/{op_id}", response_model=Operacao)
async def get_operation(op_id: str):
    row = await db.operations.find_one({"id": op_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Operação não encontrada")
    return Operacao(**row)


@protected_router.delete("/operations/{op_id}")
async def delete_operation(op_id: str):
    res = await db.operations.delete_one({"id": op_id})
    if res.deleted_count == 0:
        raise HTTPException(404, "Operação não encontrada")
    return {"ok": True}


@protected_router.post("/operations/{op_id}/cheques/{idx}/receber", response_model=Operacao)
async def receber_cheque(op_id: str, idx: int):
    row = await db.operations.find_one({"id": op_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Operação não encontrada")
    cheques = row.get("cheques", [])
    if idx < 0 or idx >= len(cheques):
        raise HTTPException(404, "Cheque inexistente")
    ch = cheques[idx]
    # Quando o cheque é recebido, o juros_pendente acumulado (rolagem "pagar no final") entra no caixa
    # — vira juros_pago para contabilidade do dashboard
    pendente = float(ch.get("juros_pendente", 0) or 0)
    if pendente > 0:
        ch["juros_pago"] = round(float(ch.get("juros_pago", 0) or 0) + pendente, 2)
        ch["juros_pendente"] = 0.0
    ch["recebido"] = True
    ch["data_recebimento"] = _today_br().isoformat()
    cheques[idx] = ch
    await db.operations.update_one({"id": op_id}, {"$set": {"cheques": cheques}})
    row["cheques"] = cheques
    return Operacao(**row)


@protected_router.post("/operations/{op_id}/cheques/{idx}/quitar-antecipado", response_model=Operacao)
async def quitar_cheque_antecipado(op_id: str, idx: int):
    """Quita o cheque ANTES do vencimento cobrando juros somente pelos dias reais.

    Se o cliente já pagou juros parcial (juros_pago > 0), o juros final
    do cheque vira `novo_juros - juros_pago` (cap em 0). O juros_pago é
    "consumido" pra evitar cobrança em dobro no fluxo de caixa.
    """
    row = await db.operations.find_one({"id": op_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Operação não encontrada")
    cheques = row.get("cheques", [])
    if idx < 0 or idx >= len(cheques):
        raise HTTPException(404, "Cheque inexistente")
    if cheques[idx].get("recebido"):
        raise HTTPException(400, "Cheque já está marcado como recebido")

    base = _parse_date(row.get("data_operacao") or _today_br().isoformat())
    today = _today_br()
    dias_reais = max(1, (today - base).days)  # cobra ao menos 1 dia

    valor = float(cheques[idx].get("valor", 0))
    taxa = float(row.get("taxa", 0))
    tipo = row.get("tipo_juros", "simples")
    periodo = row.get("periodo_taxa", "mensal")
    juros_proporcional = round(calcular_juros(valor, dias_reais, taxa, tipo, periodo), 2)

    juros_pago_atual = round(float(cheques[idx].get("juros_pago", 0) or 0), 2)
    # Juros final (a entrar no caixa nesse momento) = proporcional - já recebido
    juros_a_cobrar_agora = round(max(0.0, juros_proporcional - juros_pago_atual), 2)

    desconto = round(float(cheques[idx].get("juros", 0)) - juros_proporcional, 2)

    cheques[idx]["juros"] = juros_a_cobrar_agora
    cheques[idx]["liquido"] = round(valor - juros_a_cobrar_agora, 2)
    cheques[idx]["dias"] = dias_reais
    cheques[idx]["recebido"] = True
    cheques[idx]["data_recebimento"] = today.isoformat()
    cheques[idx]["quitado_antecipado"] = True
    cheques[idx]["desconto_antecipacao"] = desconto
    # Salva o juros total da quitação pra histórico/rollback
    cheques[idx]["juros_total_quitacao"] = juros_proporcional
    cheques[idx]["juros_pago_no_momento_quitacao"] = juros_pago_atual

    # Recalcula totais da operação
    total_bruto = sum(c.get("valor", 0) for c in cheques)
    total_juros = sum(c.get("juros", 0) for c in cheques)
    total_liquido = round(total_bruto - total_juros, 2)

    await db.operations.update_one(
        {"id": op_id},
        {"$set": {
            "cheques": cheques,
            "total_juros": round(total_juros, 2),
            "total_liquido": total_liquido,
        }},
    )
    row["cheques"] = cheques
    row["total_juros"] = round(total_juros, 2)
    row["total_liquido"] = total_liquido
    return Operacao(**row)


@protected_router.post("/operations/{op_id}/cheques/{idx}/devolver", response_model=Operacao)
async def devolver_cheque(op_id: str, idx: int):
    """Devolve um cheque pra lista de abertos (revert do recebimento).
    Se foi quitado antecipado, também desfaz o desconto da antecipação restaurando
    o juros original do cheque (recalculado pelos dias originais)."""
    row = await db.operations.find_one({"id": op_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Operação não encontrada")
    cheques = row.get("cheques", [])
    if idx < 0 or idx >= len(cheques):
        raise HTTPException(404, "Cheque inexistente")
    ch = cheques[idx]
    ch["recebido"] = False
    ch["data_recebimento"] = None
    # Se foi quitado antecipado, restaura juros pro valor original (do dia da operação até vencimento)
    if ch.get("quitado_antecipado"):
        try:
            base = _parse_date(row.get("data_operacao") or _today_br().isoformat())
            venc = _parse_date(ch.get("vencimento"))
            dias_original = max(1, (venc - base).days)
            valor = float(ch.get("valor", 0))
            juros_original = calcular_juros(
                valor,
                dias_original,
                float(row.get("taxa", 0)),
                row.get("tipo_juros", "simples"),
                row.get("periodo_taxa", "mensal"),
            )
            ch["juros"] = round(juros_original, 2)
            ch["liquido"] = round(valor - juros_original, 2)
            ch["dias"] = dias_original
        except Exception:
            pass
        ch["quitado_antecipado"] = False
        ch.pop("desconto_antecipacao", None)
    cheques[idx] = ch
    # Recalcula totais da operação
    total_bruto = sum(c.get("valor", 0) for c in cheques)
    total_juros = sum(c.get("juros", 0) for c in cheques)
    total_liquido = round(total_bruto - total_juros, 2)
    await db.operations.update_one(
        {"id": op_id},
        {"$set": {
            "cheques": cheques,
            "total_juros": round(total_juros, 2),
            "total_liquido": total_liquido,
        }},
    )
    row["cheques"] = cheques
    row["total_juros"] = round(total_juros, 2)
    row["total_liquido"] = total_liquido
    return Operacao(**row)


@protected_router.delete("/operations/{op_id}/cheques/{idx}/pagamentos/{pidx}", response_model=Operacao)
async def del_pagamento_cheque(op_id: str, idx: int, pidx: int):
    """Apaga um recebimento parcial de juros do cheque.

    Como o `receber_juros_cheque` não mexe mais em vencimento/datas/juros/líquido
    (apenas acumula `juros_pago`), o rollback é simples: estorna `juros_pago`
    pelo valor do pagamento e remove a entrada do histórico.

    Para pagamentos LEGADOS (que mudavam vencimento), restaura o vencimento
    anterior se houver snapshot.
    """
    row = await db.operations.find_one({"id": op_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Operação não encontrada")
    cheques = row.get("cheques", [])
    if idx < 0 or idx >= len(cheques):
        raise HTTPException(404, "Cheque inexistente")
    ch = cheques[idx]
    pgs = list(ch.get("juros_pagamentos") or [])
    if pidx < 0 or pidx >= len(pgs):
        raise HTTPException(404, "Pagamento inexistente")

    pag = pgs[pidx]
    valor_removido = float(pag.get("valor", 0) or 0)
    tipo_pag = pag.get("tipo")
    is_rolagem = tipo_pag == "rolagem"
    is_legado = bool(pag.get("vencimento_anterior")) and not is_rolagem
    pgs.pop(pidx)

    if is_rolagem:
        # Desfaz a rolagem: volta o vencimento anterior, estorna do bucket certo
        venc_anterior = pag.get("vencimento_anterior")
        if venc_anterior:
            ch["vencimento"] = venc_anterior
            try:
                op_start = _parse_date(row.get("data_operacao"))
                venc_d = _parse_date(venc_anterior)
                ch["dias"] = max(0, (venc_d - op_start).days)
            except Exception:
                pass
        if pag.get("pagar_agora"):
            ch["juros_pago"] = max(0.0, round(float(ch.get("juros_pago", 0) or 0) - valor_removido, 2))
        else:
            ch["juros_pendente"] = max(0.0, round(float(ch.get("juros_pendente", 0) or 0) - valor_removido, 2))
    else:
        # Estorna juros_pago (parcial simples)
        ch["juros_pago"] = max(0.0, round(float(ch.get("juros_pago", 0) or 0) - valor_removido, 2))

    # Rollback compat: se for pagamento LEGADO (que mexia em vencimento), restaura snapshot
    if is_legado:
        venc_anterior = pag.get("vencimento_anterior")
        if venc_anterior:
            ch["vencimento"] = venc_anterior
        if pgs:
            last_pag = pgs[-1]
            ch["data_juros_inicio"] = last_pag.get("data") or row.get("data_operacao")
        else:
            ch["data_juros_inicio"] = row.get("data_operacao")
        try:
            venc_d = _parse_date(ch.get("vencimento"))
            start_d = _parse_date(ch.get("data_juros_inicio") or row.get("data_operacao"))
            remaining = max(0, (venc_d - start_d).days)
            ch["dias"] = remaining
            ch["juros"] = round(
                calcular_juros(
                    float(ch.get("valor", 0) or 0),
                    remaining,
                    float(row.get("taxa", 0) or 0),
                    row.get("tipo_juros", "simples"),
                    row.get("periodo_taxa", "mensal"),
                ),
                2,
            )
            ch["liquido"] = round(float(ch.get("valor", 0) or 0) - ch["juros"], 2)
        except Exception:
            pass

    ch["juros_pagamentos"] = pgs
    cheques[idx] = ch

    # Recalcula totais da operação
    total_bruto = sum(c.get("valor", 0) for c in cheques)
    total_juros = sum(c.get("juros", 0) for c in cheques)
    total_liquido = round(total_bruto - total_juros, 2)

    await db.operations.update_one(
        {"id": op_id},
        {"$set": {
            "cheques": cheques,
            "total_juros": round(total_juros, 2),
            "total_liquido": total_liquido,
        }},
    )
    row["cheques"] = cheques
    row["total_juros"] = round(total_juros, 2)
    row["total_liquido"] = total_liquido
    return Operacao(**row)


@protected_router.post("/operations/{op_id}/cheques/{idx}/receber-juros", response_model=Operacao)
async def receber_juros_cheque(op_id: str, idx: int, valor: Optional[float] = None):
    """Recebe juros parcial do cheque SEM mexer no vencimento/datas (igual empréstimo).

    Apenas acumula `juros_pago`. O frontend deduz esse valor do total devido
    (juros contratado + mora acumulada). O vencimento original e o face permanecem
    intactos — se a dívida estava vencida, continua vencida; o cliente paga parte
    dos juros mas a dívida principal continua devida no mesmo prazo.
    """
    row = await db.operations.find_one({"id": op_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Operação não encontrada")
    cheques = row.get("cheques", [])
    if idx < 0 or idx >= len(cheques):
        raise HTTPException(404, "Cheque inexistente")
    ch = cheques[idx]
    if ch.get("recebido"):
        raise HTTPException(400, "Cheque já recebido por completo")

    today = _today_br()
    start_iso = ch.get("data_juros_inicio") or row.get("data_operacao")
    start = _parse_date(start_iso)
    dias_usados = max(0, (today - start).days)
    if dias_usados == 0:
        dias_usados = 1

    valor_face = float(ch.get("valor", 0) or 0)
    taxa = float(row.get("taxa", 0) or 0)
    tipo_juros = row.get("tipo_juros", "simples")
    periodo_taxa = row.get("periodo_taxa", "mensal")

    # Juros devido até hoje (informativo, para metadata)
    juros_devido_total = round(
        calcular_juros(valor_face, dias_usados, taxa, tipo_juros, periodo_taxa), 2
    )
    valor_recebido = round(float(valor), 2) if valor is not None else juros_devido_total
    if valor_recebido <= 0:
        raise HTTPException(400, "Valor recebido precisa ser maior que zero")

    # ÚNICO update: incrementa juros_pago. NÃO mexe em vencimento, data_juros_inicio, juros, liquido.
    ch["juros_pago"] = round(float(ch.get("juros_pago", 0) or 0) + valor_recebido, 2)
    existing_pgs = list(ch.get("juros_pagamentos") or [])
    existing_pgs.append({
        "valor": valor_recebido,
        "data": today.isoformat(),
        "dias_usados": dias_usados,
        "juros_devido_no_momento": juros_devido_total,
        "tipo": "parcial",
    })
    ch["juros_pagamentos"] = existing_pgs
    cheques[idx] = ch

    await db.operations.update_one(
        {"id": op_id},
        {"$set": {"cheques": cheques}},
    )
    row["cheques"] = cheques
    return Operacao(**row)


@protected_router.post("/operations/{op_id}/cheques/{idx}/prorrogar", response_model=Operacao)
async def prorrogar_cheque(op_id: str, idx: int, dias: int = 30, pagar_agora: bool = True):
    """Prorroga o cheque por +15 ou +30 dias cobrando juros do novo período.

    - `dias`: 15 ou 30 (período fixo, sem cálculo diário).
    - `pagar_agora=True`: juros entra direto no caixa (`juros_pago` += juros).
    - `pagar_agora=False`: juros vira "juros pendente" — cliente paga no final junto com o face.

    Em ambos os casos, o `vencimento` do cheque é empurrado para frente em `dias`.
    """
    if dias not in (15, 30):
        raise HTTPException(400, "Dias precisa ser 15 ou 30")
    row = await db.operations.find_one({"id": op_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Operação não encontrada")
    cheques = row.get("cheques", [])
    if idx < 0 or idx >= len(cheques):
        raise HTTPException(404, "Cheque inexistente")
    ch = cheques[idx]
    if ch.get("recebido"):
        raise HTTPException(400, "Cheque já recebido")

    valor_face = float(ch.get("valor", 0) or 0)
    taxa = float(row.get("taxa", 0) or 0)
    # Juros fixo por período: face × (taxa%/30) × dias para mensal, ou face × taxa% × dias para diária
    if row.get("periodo_taxa", "mensal") == "mensal":
        juros = round(valor_face * (taxa / 100) * (dias / 30.0), 2)
    else:
        juros = round(valor_face * (taxa / 100) * dias, 2)

    venc_anterior = _parse_date(ch.get("vencimento"))
    novo_venc = venc_anterior + timedelta(days=dias)
    today = _today_br()

    if pagar_agora:
        ch["juros_pago"] = round(float(ch.get("juros_pago", 0) or 0) + juros, 2)
    else:
        ch["juros_pendente"] = round(float(ch.get("juros_pendente", 0) or 0) + juros, 2)

    ch["vencimento"] = novo_venc.isoformat()
    # Re-atualiza prazo informativo (dias do início da operação até o novo venc)
    try:
        op_start = _parse_date(row.get("data_operacao"))
        ch["dias"] = max(0, (novo_venc - op_start).days)
    except Exception:
        pass

    existing_pgs = list(ch.get("juros_pagamentos") or [])
    existing_pgs.append({
        "tipo": "rolagem",
        "dias": dias,
        "valor": juros,
        "pagar_agora": bool(pagar_agora),
        "data": today.isoformat(),
        "vencimento_anterior": venc_anterior.isoformat(),
        "vencimento_novo": novo_venc.isoformat(),
    })
    ch["juros_pagamentos"] = existing_pgs
    cheques[idx] = ch

    await db.operations.update_one(
        {"id": op_id},
        {"$set": {"cheques": cheques}},
    )
    row["cheques"] = cheques
    return Operacao(**row)


# Empréstimos
class EmprestimoCalcRequest(BaseModel):
    valor_principal: float
    taxa: float
    periodo_taxa: Literal["mensal", "diaria"] = "mensal"
    tipo_juros: Literal["simples", "composto"] = "simples"
    prazo_dias: int
    data_emprestimo: Optional[str] = None


@protected_router.post("/emprestimos/calc")
async def calc_emprestimo(req: EmprestimoCalcRequest):
    base = _parse_date(req.data_emprestimo) if req.data_emprestimo else _today_br()
    venc = base + timedelta(days=req.prazo_dias)
    juros = calcular_juros(req.valor_principal, req.prazo_dias, req.taxa, req.tipo_juros, req.periodo_taxa)
    return {
        "valor_principal": round(req.valor_principal, 2),
        "juros_total": juros,
        "valor_total": round(req.valor_principal + juros, 2),
        "data_vencimento": venc.isoformat(),
        "prazo_dias": req.prazo_dias,
    }


@protected_router.post("/emprestimos", response_model=Emprestimo)
async def create_emprestimo(payload: EmprestimoCreate, _gate: dict = Depends(_require_can_write)):
    base = _parse_date(payload.data_emprestimo) if payload.data_emprestimo else _today_br()
    venc = base + timedelta(days=payload.prazo_dias)
    juros = calcular_juros(payload.valor_principal, payload.prazo_dias, payload.taxa, payload.tipo_juros, payload.periodo_taxa)
    e = Emprestimo(
        client_id=payload.client_id,
        client_name=payload.client_name or "",
        valor_principal=round(payload.valor_principal, 2),
        taxa=payload.taxa,
        periodo_taxa=payload.periodo_taxa,
        tipo_juros=payload.tipo_juros,
        data_emprestimo=base.isoformat(),
        prazo_dias=payload.prazo_dias,
        data_vencimento=venc.isoformat(),
        juros_total=juros,
        valor_total=round(payload.valor_principal + juros, 2),
        despesa=round(payload.despesa or 0.0, 2),
        observacoes=payload.observacoes or "",
        status="aberto",
    )
    await db.emprestimos.insert_one(e.dict())
    return e


@protected_router.get("/emprestimos", response_model=List[Emprestimo])
async def list_emprestimos():
    rows = await db.emprestimos.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return [Emprestimo(**r) for r in rows]


@protected_router.get("/emprestimos/{eid}", response_model=Emprestimo)
async def get_emprestimo(eid: str):
    row = await db.emprestimos.find_one({"id": eid}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Empréstimo não encontrado")
    return Emprestimo(**row)


@protected_router.post("/emprestimos/{eid}/quitar", response_model=Emprestimo)
async def quitar_emprestimo(eid: str):
    """Quita o empréstimo cobrando: capital + juros original + juros_pendente
    + MORA dos dias entre o ÚLTIMO vencimento e hoje (se vencido).

    Tudo que cliente já pagou via rolagem "pagar agora" (juros_pago) NÃO é cobrado
    de novo no caixa — entra como crédito que abate o saldo a pagar agora.

    Mora dos dias atrasados ANTES da última rolagem é "perdoada" (já zerou ao rolar).
    """
    row = await db.emprestimos.find_one({"id": eid}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Empréstimo não encontrado")
    if row.get("status") == "quitado":
        raise HTTPException(400, "Empréstimo já quitado")

    today = _today_br()
    principal = float(row.get("valor_principal", 0) or 0)
    taxa = float(row.get("taxa", 0) or 0)
    tipo_juros = row.get("tipo_juros", "simples")
    periodo_taxa = row.get("periodo_taxa", "mensal")

    juros_original = float(row.get("juros_total", 0) or 0)  # juros do contrato original (1º período)
    juros_pendente = float(row.get("juros_pendente", 0) or 0)  # acumulado via rolagem "pagar no final"
    juros_pago = round(float(row.get("juros_pago", 0) or 0), 2)  # já recebido via rolagem "pagar agora"

    # Mora: só dos dias entre o ÚLTIMO vencimento atual e hoje (se atrasou)
    venc_atual = _parse_date(row.get("data_vencimento"))
    dias_atraso = max(0, (today - venc_atual).days)
    mora = 0.0
    if dias_atraso > 0:
        mora = round(calcular_juros(principal, dias_atraso, taxa, tipo_juros, periodo_taxa), 2)

    # Total devido pelo cliente = principal + juros original + juros_pendente + mora
    total_devido = round(principal + juros_original + juros_pendente + mora, 2)
    # Total de juros (sem principal) que vira receita ao quitar
    total_juros_finais = round(juros_original + juros_pendente + mora, 2)
    # Delta novo recebido em juros agora = total juros − o que já foi pago em juros
    delta_juros_agora = round(max(0.0, total_juros_finais - juros_pago), 2)
    # Saldo total a pagar (principal + juros restante) — só pra exibir no recibo
    saldo_a_pagar_agora = round(max(0.0, total_devido - juros_pago), 2)

    # Atualiza valor_total/juros_total pra refletir o número real cobrado
    novo_juros_total = round(juros_original + juros_pendente + mora, 2)
    valor_total_final = round(principal + novo_juros_total, 2)

    juros_pagamentos = list(row.get("juros_pagamentos") or [])
    juros_pagamentos.append({
        # Só o delta efetivamente entrando no caixa agora (não duplica)
        "valor": delta_juros_agora,
        "saldo_total_pago": saldo_a_pagar_agora,
        "data": today.isoformat(),
        "tipo": "quitacao",
        "principal": principal,
        "juros_original": juros_original,
        "juros_pendente_consumido": juros_pendente,
        "mora_cobrada": mora,
        "dias_atraso": dias_atraso,
        # Snapshots pra reabrir corretamente
        "juros_total_anterior": row.get("juros_total"),
        "valor_total_anterior": row.get("valor_total"),
        "juros_pago_anterior": juros_pago,
        "juros_pendente_anterior": juros_pendente,
        "data_vencimento_anterior": row.get("data_vencimento"),
    })

    updates = {
        "status": "quitado",
        "data_quitacao": today.isoformat(),
        "juros_total": novo_juros_total,
        "valor_total": valor_total_final,
        # juros_pago final = total dos JUROS recebidos (NÃO inclui principal)
        "juros_pago": total_juros_finais,
        "juros_pendente": 0.0,  # consumido na quitação
        "juros_pagamentos": juros_pagamentos,
        "dias_quitacao": dias_atraso,
    }
    await db.emprestimos.update_one({"id": eid}, {"$set": updates})
    row.update(updates)
    return Emprestimo(**row)


@protected_router.post("/emprestimos/{eid}/amortizar", response_model=Emprestimo)
async def amortizar_emprestimo(eid: str, valor: float):
    """Amortização parcial do capital do empréstimo.
    O cliente paga `valor` que reduz o `valor_principal`. Os juros do período
    são recalculados sobre o novo principal (menor), e `valor_total` é atualizado.
    """
    if valor is None or float(valor) <= 0:
        raise HTTPException(400, "Valor de amortização inválido")
    row = await db.emprestimos.find_one({"id": eid}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Empréstimo não encontrado")
    if row.get("status") == "quitado":
        raise HTTPException(400, "Empréstimo já quitado")

    principal_atual = float(row.get("valor_principal", 0) or 0)
    valor = round(float(valor), 2)
    if valor >= principal_atual:
        # Pagou todo o restante do principal → quita
        novo_principal = 0.0
    else:
        novo_principal = round(principal_atual - valor, 2)

    today = _today_br()
    prazo = int(row.get("prazo_dias", 30) or 30)
    taxa = float(row.get("taxa", 0) or 0)
    tipo_juros = row.get("tipo_juros", "simples")
    periodo_taxa = row.get("periodo_taxa", "mensal")

    novo_juros_total = calcular_juros(novo_principal, prazo, taxa, tipo_juros, periodo_taxa)
    novo_valor_total = round(novo_principal + novo_juros_total, 2)

    # Snapshot do estado anterior pra permitir desfazer
    nova_amort = {
        "valor": valor,
        "data": today.isoformat(),
        "principal_anterior": principal_atual,
        "principal_novo": novo_principal,
        "juros_total_anterior": row.get("juros_total"),
        "juros_total_novo": round(novo_juros_total, 2),
        "valor_total_anterior": row.get("valor_total"),
        "valor_total_novo": novo_valor_total,
    }

    updates = {
        "valor_principal": novo_principal,
        "juros_total": round(novo_juros_total, 2),
        "valor_total": novo_valor_total,
        "amortizacoes": (row.get("amortizacoes") or []) + [nova_amort],
    }
    # Se zerou o principal → quita o empréstimo
    if novo_principal <= 0:
        updates["status"] = "quitado"
        updates["data_quitacao"] = today.isoformat()
        updates["valor_total"] = 0.0
        updates["juros_total"] = 0.0

    await db.emprestimos.update_one({"id": eid}, {"$set": updates})
    row.update(updates)
    return Emprestimo(**row)


@protected_router.delete("/emprestimos/{eid}/amortizacoes/{idx}", response_model=Emprestimo)
async def del_amortizacao_emprestimo(eid: str, idx: int):
    """Desfaz uma amortização: restaura `valor_principal`, `juros_total` e `valor_total`
    para o estado anterior salvo no snapshot."""
    row = await db.emprestimos.find_one({"id": eid}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Empréstimo não encontrado")
    amorts = list(row.get("amortizacoes") or [])
    if idx < 0 or idx >= len(amorts):
        raise HTTPException(404, "Amortização inexistente")
    amort = amorts[idx]
    amorts.pop(idx)
    updates = {
        "valor_principal": float(amort.get("principal_anterior", row.get("valor_principal", 0))),
        "juros_total": float(amort.get("juros_total_anterior", row.get("juros_total", 0))),
        "valor_total": float(amort.get("valor_total_anterior", row.get("valor_total", 0))),
        "amortizacoes": amorts,
    }
    # Se a amortização havia quitado o empréstimo, reabre
    if row.get("status") == "quitado":
        updates["status"] = "aberto"
        updates["data_quitacao"] = None
    await db.emprestimos.update_one({"id": eid}, {"$set": updates})
    row.update(updates)
    return Emprestimo(**row)


@protected_router.post("/operations/{op_id}/cheques/{idx}/amortizar", response_model=Operacao)
async def amortizar_cheque(op_id: str, idx: int, valor: float):
    """Amortização parcial do face value do cheque.
    O cliente paga `valor` que reduz o `valor` (face) do cheque. O `juros` é
    recalculado sobre o novo face value pelos dias remanescentes.
    """
    if valor is None or float(valor) <= 0:
        raise HTTPException(400, "Valor de amortização inválido")
    row = await db.operations.find_one({"id": op_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Operação não encontrada")
    cheques = row.get("cheques", [])
    if idx < 0 or idx >= len(cheques):
        raise HTTPException(404, "Cheque inexistente")
    ch = cheques[idx]
    if ch.get("recebido"):
        raise HTTPException(400, "Cheque já recebido por completo")

    face_atual = float(ch.get("valor", 0) or 0)
    valor = round(float(valor), 2)
    today = _today_br()
    novo_face = max(0.0, round(face_atual - valor, 2))

    # Snapshot
    nova_amort = {
        "valor": valor,
        "data": today.isoformat(),
        "face_anterior": face_atual,
        "face_novo": novo_face,
        "juros_anterior": ch.get("juros"),
        "liquido_anterior": ch.get("liquido"),
    }

    # Recalcula juros do face novo pelos dias remanescentes (data_juros_inicio → vencimento)
    try:
        start_d = _parse_date(ch.get("data_juros_inicio") or row.get("data_operacao"))
        venc_d = _parse_date(ch.get("vencimento"))
        remaining = max(0, (venc_d - start_d).days)
        novo_juros = calcular_juros(
            novo_face,
            remaining,
            float(row.get("taxa", 0) or 0),
            row.get("tipo_juros", "simples"),
            row.get("periodo_taxa", "mensal"),
        )
        ch["dias"] = remaining
    except Exception:
        novo_juros = 0.0

    ch["valor"] = novo_face
    ch["juros"] = round(novo_juros, 2)
    ch["liquido"] = round(novo_face - novo_juros, 2)
    existing_amorts = list(ch.get("amortizacoes") or [])
    existing_amorts.append(nova_amort)
    ch["amortizacoes"] = existing_amorts

    # Se zerou o face → marca como recebido
    if novo_face <= 0:
        ch["recebido"] = True
        ch["data_recebimento"] = today.isoformat()
        ch["juros"] = 0.0
        ch["liquido"] = 0.0

    cheques[idx] = ch
    # Recalcula totais
    total_bruto = sum(c.get("valor", 0) for c in cheques)
    total_juros = sum(c.get("juros", 0) for c in cheques)
    total_liquido = round(total_bruto - total_juros, 2)
    await db.operations.update_one(
        {"id": op_id},
        {"$set": {
            "cheques": cheques,
            "total_bruto": round(total_bruto, 2),
            "total_juros": round(total_juros, 2),
            "total_liquido": total_liquido,
        }},
    )
    row["cheques"] = cheques
    row["total_bruto"] = round(total_bruto, 2)
    row["total_juros"] = round(total_juros, 2)
    row["total_liquido"] = total_liquido
    return Operacao(**row)


@protected_router.delete("/operations/{op_id}/cheques/{idx}/amortizacoes/{aidx}", response_model=Operacao)
async def del_amortizacao_cheque(op_id: str, idx: int, aidx: int):
    """Desfaz uma amortização do cheque."""
    row = await db.operations.find_one({"id": op_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Operação não encontrada")
    cheques = row.get("cheques", [])
    if idx < 0 or idx >= len(cheques):
        raise HTTPException(404, "Cheque inexistente")
    ch = cheques[idx]
    amorts = list(ch.get("amortizacoes") or [])
    if aidx < 0 or aidx >= len(amorts):
        raise HTTPException(404, "Amortização inexistente")
    amort = amorts[aidx]
    amorts.pop(aidx)
    ch["valor"] = float(amort.get("face_anterior", ch.get("valor", 0)))
    if amort.get("juros_anterior") is not None:
        ch["juros"] = float(amort["juros_anterior"])
    if amort.get("liquido_anterior") is not None:
        ch["liquido"] = float(amort["liquido_anterior"])
    ch["amortizacoes"] = amorts
    # Se tinha quitado por zerar face, reabre
    if ch.get("recebido") and ch.get("valor", 0) > 0:
        ch["recebido"] = False
        ch["data_recebimento"] = None
    cheques[idx] = ch
    total_bruto = sum(c.get("valor", 0) for c in cheques)
    total_juros = sum(c.get("juros", 0) for c in cheques)
    total_liquido = round(total_bruto - total_juros, 2)
    await db.operations.update_one(
        {"id": op_id},
        {"$set": {
            "cheques": cheques,
            "total_bruto": round(total_bruto, 2),
            "total_juros": round(total_juros, 2),
            "total_liquido": total_liquido,
        }},
    )
    row["cheques"] = cheques
    row["total_bruto"] = round(total_bruto, 2)
    row["total_juros"] = round(total_juros, 2)
    row["total_liquido"] = total_liquido
    return Operacao(**row)


@protected_router.post("/emprestimos/{eid}/prorrogar", response_model=Emprestimo)
async def prorrogar_emprestimo(eid: str, dias: int = 30, pagar_agora: bool = True):
    """Prorroga o empréstimo por +15 ou +30 dias cobrando juros do novo período.

    Mesma lógica do cheque:
    - `dias`: 15 ou 30 (período fixo).
    - `pagar_agora=True`: juros entra direto no caixa (`juros_pago` += juros).
    - `pagar_agora=False`: juros vira "juros_pendente" — cliente paga junto ao quitar.

    A `data_vencimento` é empurrada +dias a partir do vencimento atual. A mora
    acumulada dos dias entre o vencimento anterior e a data da rolagem é
    "perdoada" — não é cobrada na rolagem.
    """
    if dias not in (15, 30):
        raise HTTPException(400, "Dias precisa ser 15 ou 30")
    row = await db.emprestimos.find_one({"id": eid}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Empréstimo não encontrado")
    if row.get("status") == "quitado":
        raise HTTPException(400, "Empréstimo já quitado")

    principal = float(row.get("valor_principal", 0) or 0)
    taxa = float(row.get("taxa", 0) or 0)
    periodo_taxa = row.get("periodo_taxa", "mensal")
    if periodo_taxa == "mensal":
        juros = round(principal * (taxa / 100) * (dias / 30.0), 2)
    else:
        juros = round(principal * (taxa / 100) * dias, 2)

    venc_anterior = _parse_date(row.get("data_vencimento"))
    novo_venc = venc_anterior + timedelta(days=dias)
    today = _today_br()

    # Modelo correto:
    # - SEMPRE acumula juros do novo período em juros_pendente (cliente deve no novo venc)
    # - Se "pagar_agora": cliente paga o juros equivalente (que cobre o juros anterior vencido),
    #   então juros_pago também é incrementado. Net: divida total no novo venc continua = principal + juros
    # - Se "pagar_no_final": juros_pendente acumula sem pagamento — cliente paga TUDO no final
    novo_juros_pago = float(row.get("juros_pago", 0) or 0)
    novo_juros_pendente = round(float(row.get("juros_pendente", 0) or 0) + juros, 2)
    if pagar_agora:
        novo_juros_pago = round(novo_juros_pago + juros, 2)

    juros_pagamentos = list(row.get("juros_pagamentos") or [])
    juros_pagamentos.append({
        "tipo": "rolagem",
        "dias": dias,
        "valor": juros,
        "juros_adicionado": juros,  # backup explícito do valor pendente adicionado
        "pagar_agora": bool(pagar_agora),
        "data": today.isoformat(),
        "vencimento_anterior": venc_anterior.isoformat(),
        "vencimento_novo": novo_venc.isoformat(),
    })

    updates = {
        "data_vencimento": novo_venc.isoformat(),
        "juros_pago": novo_juros_pago,
        "juros_pendente": novo_juros_pendente,
        "juros_pagamentos": juros_pagamentos,
        # Mantém prazo_dias original (informativo). data_emprestimo NÃO muda.
    }
    await db.emprestimos.update_one({"id": eid}, {"$set": updates})
    row.update(updates)
    return Emprestimo(**row)


@protected_router.post("/emprestimos/{eid}/receber-juros", response_model=Emprestimo)
async def receber_juros_emprestimo(
    eid: str,
    prazo_dias_extra: Optional[int] = None,
    valor: Optional[float] = None,
):
    """Recebe juros do empréstimo usando lógica de "DIAS COBERTOS":

    O valor pago é convertido em "dias de juros" (valor / juros_por_dia) e a
    `data_emprestimo` rola pra frente equivalente a esses dias. O `data_vencimento`
    sempre se atualiza pra (nova data_emprestimo + prazo_dias).

    Cenários:
      • Pagou exatamente o juros devido pelos dias usados → empréstimo fica em dia
        (vencimento = hoje + prazo).
      • Pagou menos → empréstimo ainda pode ficar vencido, mas data_emprestimo
        avança proporcionalmente. O saldo devedor restante = dias_usados_no_novo_ciclo × juros_por_dia.
      • Pagou mais (antecipado) → vencimento vai pro futuro além do prazo padrão.
    """
    row = await db.emprestimos.find_one({"id": eid}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Empréstimo não encontrado")
    if row.get("status") == "quitado":
        raise HTTPException(400, "Empréstimo já quitado")

    today = _today_br()
    inicio = _parse_date(row.get("data_emprestimo"))
    dias_usados = max(0, (today - inicio).days)
    if dias_usados == 0:
        dias_usados = 1

    principal = float(row.get("valor_principal", 0) or 0)
    prazo = int(row.get("prazo_dias", 30) or 30)
    novo_prazo = int(prazo_dias_extra) if prazo_dias_extra is not None else prazo
    if novo_prazo < 1:
        novo_prazo = prazo

    # Juros pelo período padrão e taxa diária
    juros_periodo = calcular_juros(
        principal,
        prazo,
        float(row.get("taxa", 0) or 0),
        row.get("tipo_juros", "simples"),
        row.get("periodo_taxa", "mensal"),
    )
    juros_por_dia = juros_periodo / max(prazo, 1)

    # Juros DEVIDO pelos dias realmente usados (referência)
    juros_devido = round(juros_por_dia * dias_usados, 2)

    valor_recebido = round(float(valor), 2) if valor is not None else juros_devido
    if valor_recebido <= 0:
        raise HTTPException(400, "Valor recebido precisa ser maior que zero")

    # === PAGAMENTO PARCIAL — NÃO ALTERA VENCIMENTO ===
    # O valor pago apenas reduz o saldo de juros a receber. Vencimento, data_emprestimo
    # e juros_total permanecem como estão. O cliente continua devendo o restante do
    # juros (incluindo os dias vencidos).
    dias_cobertos = (valor_recebido / juros_por_dia) if juros_por_dia > 0 else dias_usados
    leftover_dias = round(dias_usados - dias_cobertos)
    # Mantém datas inalteradas
    nova_data_emprestimo = row.get("data_emprestimo")
    nova_data_vencimento = row.get("data_vencimento")
    novo_prazo = int(row.get("prazo_dias", 30) or 30)

    novo_juros = calcular_juros(
        principal,
        novo_prazo,
        float(row.get("taxa", 0) or 0),
        row.get("tipo_juros", "simples"),
        row.get("periodo_taxa", "mensal"),
    )

    updates = {
        "juros_pago": round(float(row.get("juros_pago", 0)) + valor_recebido, 2),
        "juros_pagamentos": (row.get("juros_pagamentos") or []) + [
            {
                "valor": valor_recebido,
                "data": today.isoformat(),
                "tipo": "juros_recebido",
                "dias_usados": dias_usados,
                "dias_cobertos": round(dias_cobertos, 2),
                "leftover_dias": leftover_dias,
                "data_emprestimo_anterior": row.get("data_emprestimo"),
                "data_vencimento_anterior": row.get("data_vencimento"),
                "prazo_dias_anterior": prazo,
                "juros_total_anterior": row.get("juros_total"),
                "valor_total_anterior": row.get("valor_total"),
                "juros_pago_anterior": float(row.get("juros_pago", 0) or 0),
                "juros_pendente_anterior": float(row.get("juros_pendente", 0) or 0),
            }
        ],
        "data_juros_recebido": today.isoformat(),
        "data_emprestimo": nova_data_emprestimo,
        "prazo_dias": novo_prazo,
        "data_vencimento": nova_data_vencimento,
        "juros_total": novo_juros,
        "valor_total": round(principal + novo_juros, 2),
    }

    await db.emprestimos.update_one({"id": eid}, {"$set": updates})
    row.update(updates)
    return Emprestimo(**row)


class EmprestimoEdit(BaseModel):
    valor_principal: Optional[float] = None
    taxa: Optional[float] = None
    prazo_dias: Optional[int] = None
    periodo_taxa: Optional[Literal["mensal", "diaria"]] = None
    tipo_juros: Optional[Literal["simples", "composto"]] = None
    despesa: Optional[float] = None
    observacoes: Optional[str] = None
    data_emprestimo: Optional[str] = None
    data_vencimento: Optional[str] = None


@protected_router.patch("/emprestimos/{eid}", response_model=Emprestimo)
async def edit_emprestimo(eid: str, payload: EmprestimoEdit):
    row = await db.emprestimos.find_one({"id": eid}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Empréstimo não encontrado")
    body = payload.dict(exclude_unset=True)
    principal = body.get("valor_principal", row["valor_principal"])
    taxa = body.get("taxa", row["taxa"])
    prazo = body.get("prazo_dias", row["prazo_dias"])
    periodo = body.get("periodo_taxa", row["periodo_taxa"])
    tipo = body.get("tipo_juros", row["tipo_juros"])
    juros = calcular_juros(principal, prazo, taxa, tipo, periodo)
    base_str = body.get("data_emprestimo", row["data_emprestimo"])
    base = _parse_date(base_str)
    body["valor_principal"] = round(principal, 2)
    body["taxa"] = taxa
    body["prazo_dias"] = prazo
    body["periodo_taxa"] = periodo
    body["tipo_juros"] = tipo
    body["juros_total"] = juros
    body["valor_total"] = round(principal + juros, 2)
    body["data_emprestimo"] = base.isoformat()
    # Se a data_vencimento foi enviada manualmente, usa ela; senão calcula
    if "data_vencimento" in body and body["data_vencimento"]:
        body["data_vencimento"] = _parse_date(body["data_vencimento"]).isoformat()
    else:
        body["data_vencimento"] = (base + timedelta(days=prazo)).isoformat()
    if "despesa" in body and body["despesa"] is not None:
        body["despesa"] = round(body["despesa"], 2)
    await db.emprestimos.update_one({"id": eid}, {"$set": body})
    row.update(body)
    return Emprestimo(**row)


@protected_router.delete("/emprestimos/{eid}/pagamentos/{idx}", response_model=Emprestimo)
async def del_pagamento_emprestimo(eid: str, idx: int):
    """Apaga um pagamento do empréstimo e desfaz o estado anterior.

    Tipos:
    - "rolagem" (novo modelo): volta vencimento + estorna do bucket certo (juros_pago ou juros_pendente)
    - "quitacao": reabre o empréstimo, restaura juros_total/valor_total e estorna
    - sem tipo / legado: apenas estorna juros_pago e tenta restaurar datas
    """
    row = await db.emprestimos.find_one({"id": eid}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Empréstimo não encontrado")
    pgs = list(row.get("juros_pagamentos") or [])
    if idx < 0 or idx >= len(pgs):
        raise HTTPException(404, "Pagamento inexistente")

    pag = pgs[idx]
    valor_removido = float(pag.get("valor", 0) or 0)
    tipo = pag.get("tipo")
    pgs.pop(idx)
    last_data = pgs[-1]["data"] if pgs else None

    updates: dict = {
        "juros_pagamentos": pgs,
        "data_juros_recebido": last_data,
    }

    if tipo == "rolagem":
        # Desfaz rolagem: volta vencimento, estorna do bucket certo
        venc_anterior = pag.get("vencimento_anterior")
        if venc_anterior:
            updates["data_vencimento"] = venc_anterior
        # CRÍTICO: o valor que foi adicionado pode estar em `valor` OU em
        # `juros_adicionado` (rolagem sem pagar_agora cria pagamento com valor=0
        # mas adiciona ao juros_pendente).
        valor_juros_rolagem = float(pag.get("juros_adicionado") or pag.get("valor_original") or valor_removido or 0)
        if pag.get("pagar_agora"):
            updates["juros_pago"] = max(0.0, round(float(row.get("juros_pago", 0) or 0) - valor_juros_rolagem, 2))
        else:
            updates["juros_pendente"] = max(0.0, round(float(row.get("juros_pendente", 0) or 0) - valor_juros_rolagem, 2))
        # Restaura também juros_total/valor_total se snapshot existe (rolagem recalcula)
        if pag.get("juros_total_anterior") is not None:
            updates["juros_total"] = float(pag["juros_total_anterior"])
        if pag.get("valor_total_anterior") is not None:
            updates["valor_total"] = float(pag["valor_total_anterior"])
    elif tipo == "juros_recebido":
        # Desfaz recebimento de juros: SEMPRE restaura snapshots integralmente
        # (não recalcula nada — usa o estado exato de ANTES do pagamento).
        if pag.get("juros_pago_anterior") is not None:
            updates["juros_pago"] = float(pag["juros_pago_anterior"])
        else:
            updates["juros_pago"] = max(0.0, round(float(row.get("juros_pago", 0) or 0) - valor_removido, 2))
        if pag.get("juros_pendente_anterior") is not None:
            updates["juros_pendente"] = float(pag["juros_pendente_anterior"])
        if pag.get("data_emprestimo_anterior"):
            updates["data_emprestimo"] = pag["data_emprestimo_anterior"]
        if pag.get("data_vencimento_anterior"):
            updates["data_vencimento"] = pag["data_vencimento_anterior"]
        if pag.get("prazo_dias_anterior") is not None:
            updates["prazo_dias"] = int(pag["prazo_dias_anterior"])
        if pag.get("juros_total_anterior") is not None:
            updates["juros_total"] = float(pag["juros_total_anterior"])
        if pag.get("valor_total_anterior") is not None:
            updates["valor_total"] = float(pag["valor_total_anterior"])
    elif tipo == "quitacao":
        # Reabre o empréstimo
        updates["status"] = "aberto"
        updates["data_quitacao"] = None
        # Restaura snapshots
        if pag.get("juros_total_anterior") is not None:
            updates["juros_total"] = pag["juros_total_anterior"]
        if pag.get("valor_total_anterior") is not None:
            updates["valor_total"] = pag["valor_total_anterior"]
        if pag.get("juros_pago_anterior") is not None:
            updates["juros_pago"] = pag["juros_pago_anterior"]
        if pag.get("juros_pendente_anterior") is not None:
            updates["juros_pendente"] = pag["juros_pendente_anterior"]
        if pag.get("data_vencimento_anterior"):
            updates["data_vencimento"] = pag["data_vencimento_anterior"]
    else:
        # Legado: estorna juros_pago e tenta restaurar datas
        novo_total_juros_pago = max(0.0, round(float(row.get("juros_pago", 0) or 0) - valor_removido, 2))
        updates["juros_pago"] = novo_total_juros_pago
        nova_data_emp = pag.get("data_emprestimo_anterior")
        nova_data_venc = pag.get("data_vencimento_anterior")
        novo_prazo = pag.get("prazo_dias_anterior") or int(row.get("prazo_dias", 30) or 30)
        novo_juros_total = pag.get("juros_total_anterior")
        novo_valor_total = pag.get("valor_total_anterior")

        if not nova_data_emp or not nova_data_venc:
            if pgs:
                nova_data_emp = pgs[-1].get("data") or row.get("data_emprestimo")
            else:
                created_at = row.get("created_at") or ""
                nova_data_emp = created_at[:10] if len(created_at) >= 10 else row.get("data_emprestimo")
            try:
                base = _parse_date(nova_data_emp)
                nova_data_venc = (base + timedelta(days=novo_prazo)).isoformat()
            except Exception:
                nova_data_venc = row.get("data_vencimento")

        if novo_juros_total is None or novo_valor_total is None:
            try:
                novo_juros_total = calcular_juros(
                    float(row.get("valor_principal", 0) or 0),
                    novo_prazo,
                    float(row.get("taxa", 0) or 0),
                    row.get("tipo_juros", "simples"),
                    row.get("periodo_taxa", "mensal"),
                )
                novo_valor_total = round(float(row.get("valor_principal", 0) or 0) + novo_juros_total, 2)
            except Exception:
                novo_juros_total = row.get("juros_total", 0)
                novo_valor_total = row.get("valor_total", 0)

        updates.update({
            "data_emprestimo": nova_data_emp,
            "data_vencimento": nova_data_venc,
            "prazo_dias": novo_prazo,
            "juros_total": round(float(novo_juros_total), 2),
            "valor_total": round(float(novo_valor_total), 2),
        })

    await db.emprestimos.update_one({"id": eid}, {"$set": updates})
    row.update(updates)
    return Emprestimo(**row)


@protected_router.get("/dividas-pagas")
async def dividas_pagas():
    """Lista cheques recebidos + empréstimos quitados, ordenados por data desc."""
    ops = await db.operations.find({}, {"_id": 0}).to_list(5000)
    emps = await db.emprestimos.find({}, {"_id": 0}).to_list(5000)
    items = []
    for o in ops:
        for idx, ch in enumerate(o.get("cheques", [])):
            if not ch.get("recebido"):
                continue
            # Calcula dias entre operação e recebimento
            data_op = ch.get("data_juros_inicio") or o.get("data_operacao")
            data_rec = ch.get("data_recebimento") or o.get("data_operacao")
            try:
                d_op = _parse_date(data_op)
                d_rec = _parse_date(data_rec)
                dias_usados = max(0, (d_rec - d_op).days)
            except Exception:
                dias_usados = 0
            items.append({
                "type": "cheque",
                "id": f"{o.get('id')}-{idx}",
                "op_id": o.get("id"),
                "idx": idx,
                "client_id": o.get("client_id"),
                "client_name": o.get("client_name") or "Sem cliente",
                "valor": ch.get("valor", 0),
                "juros": ch.get("juros", 0),
                "juros_pago": ch.get("juros_pago", 0),
                "liquido": ch.get("liquido", 0),
                "data_operacao": o.get("data_operacao"),
                "data_recebimento": ch.get("data_recebimento"),
                "vencimento": ch.get("vencimento"),
                "dias_usados": dias_usados,
                "data": ch.get("data_recebimento") or o.get("data_operacao"),
                "label": f"Cheque {ch.get('numero') or ''}".strip(),
                "banco": ch.get("banco", ""),
                "observacao": ch.get("observacao", ""),
                "antecipado": ch.get("antecipado", False),
            })
    for e in emps:
        if e.get("status") != "quitado":
            continue
        items.append({
            "type": "emprestimo",
            "id": e.get("id"),
            "client_id": e.get("client_id"),
            "client_name": e.get("client_name") or "Sem cliente",
            "valor": e.get("valor_total", 0),
            "valor_principal": e.get("valor_principal", 0),
            "juros": e.get("juros_total", 0),
            "juros_pago": e.get("juros_pago", 0),
            "juros_pagamentos": e.get("juros_pagamentos") or [],
            "data": e.get("data_quitacao") or e.get("data_vencimento"),
            "data_quitacao": e.get("data_quitacao"),
            "data_emprestimo": e.get("data_emprestimo"),
            "data_vencimento": e.get("data_vencimento"),
            "dias_usados": e.get("dias_quitacao") or e.get("prazo_dias", 0),
            "prazo_dias": e.get("prazo_dias", 0),
            "label": f"Empréstimo · {e.get('prazo_dias')}d",
            "observacoes": e.get("observacoes", ""),
        })
    items.sort(key=lambda x: x["data"] or "", reverse=True)
    total = round(sum(i["valor"] for i in items), 2)
    return {"total": total, "qtd": len(items), "items": items}


@protected_router.get("/juros-por-mes")
async def juros_por_mes():
    """Agrega juros recebidos por mês (ano-mes), unindo cheques + empréstimos.

    Para empréstimos usa o array `juros_pagamentos` que registra cada recebimento.
    Para cheques usa `data_recebimento` (quando cheque foi recebido) e/ou
    `data_juros_inicio` (para juros parciais recebidos), atribuindo o `juros_pago`.
    """
    from collections import defaultdict
    ops = await db.operations.find({}, {"_id": 0}).to_list(5000)
    emps = await db.emprestimos.find({}, {"_id": 0}).to_list(5000)

    # mes -> {juros: float, qtd: int, items: [{tipo, cliente, valor, data, detalhe}]}
    grupos: dict[str, dict] = defaultdict(lambda: {"juros": 0.0, "qtd": 0, "items": []})

    # Empréstimos: cada pagamento de juros tem data
    for e in emps:
        cliente = e.get("client_name") or "Sem cliente"
        for p in (e.get("juros_pagamentos") or []):
            data = p.get("data") or ""
            if len(data) < 7:
                continue
            mes = data[:7]  # YYYY-MM
            valor = p.get("valor", 0) or 0
            grupos[mes]["juros"] += valor
            grupos[mes]["qtd"] += 1
            grupos[mes]["items"].append({
                "tipo": "emprestimo",
                "cliente": cliente,
                "valor": round(valor, 2),
                "data": data,
                "detalhe": f"Empréstimo · {p.get('dias_usados', 0)}d" + (" · quitação" if p.get("tipo") == "quitacao" else ""),
            })

    # Cheques: agrupa cada origem de juros separadamente
    for o in ops:
        cliente = o.get("client_name") or "Sem cliente"
        for ch in o.get("cheques", []):
            juros_pago = ch.get("juros_pago", 0) or 0
            # 1) Juros pago via rolagem/parcial — sempre registra se > 0
            if juros_pago > 0:
                data_jp = ch.get("data_juros_inicio") or ch.get("data_recebimento") or o.get("data_operacao") or ""
                if len(data_jp) >= 7:
                    mes_jp = data_jp[:7]
                    grupos[mes_jp]["juros"] += juros_pago
                    grupos[mes_jp]["qtd"] += 1
                    grupos[mes_jp]["items"].append({
                        "tipo": "cheque",
                        "cliente": cliente,
                        "valor": round(juros_pago, 2),
                        "data": data_jp,
                        "detalhe": f"Cheque {ch.get('numero') or ''} · juros parcial/rolagem".strip(),
                    })
            # 2) Juros embutido (c.juros) — só conta se cheque foi recebido (virou receita)
            if ch.get("recebido"):
                juros_embutido = ch.get("juros", 0) or 0
                if juros_embutido > 0:
                    data_rec = ch.get("data_recebimento") or o.get("data_operacao") or ""
                    if len(data_rec) >= 7:
                        mes_rec = data_rec[:7]
                        grupos[mes_rec]["juros"] += juros_embutido
                        grupos[mes_rec]["qtd"] += 1
                        grupos[mes_rec]["items"].append({
                            "tipo": "cheque",
                            "cliente": cliente,
                            "valor": round(juros_embutido, 2),
                            "data": data_rec,
                            "detalhe": f"Cheque {ch.get('numero') or ''}".strip() + (" · antecipado" if ch.get("quitado_antecipado") else ""),
                        })

    # Ordena mês desc e items dentro do mês desc por data
    meses_ord = sorted(grupos.keys(), reverse=True)
    resultado = []
    total_geral = 0.0
    for mes in meses_ord:
        g = grupos[mes]
        g["items"].sort(key=lambda x: x["data"] or "", reverse=True)
        resultado.append({
            "mes": mes,
            "juros": round(g["juros"], 2),
            "qtd": g["qtd"],
            "items": g["items"],
        })
        total_geral += g["juros"]
    return {"total": round(total_geral, 2), "meses": resultado}


@protected_router.post("/emprestimos/{eid}/reabrir", response_model=Emprestimo)
async def reabrir_emprestimo(eid: str):
    """Reabre um empréstimo quitado:
    - Remove o último pagamento de juros (quitação) e estorna do juros_pago
    - RESTAURA juros_total e valor_total para o estado anterior à quitação (do snapshot)
    - Se não houver snapshot, recalcula juros_total pelo período padrão
    """
    row = await db.emprestimos.find_one({"id": eid}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Empréstimo não encontrado")

    pgs = list(row.get("juros_pagamentos") or [])
    juros_pago_atual = float(row.get("juros_pago", 0) or 0)
    valor_estorno = 0.0
    juros_total_restaurar = None
    valor_total_restaurar = None
    juros_pago_restaurar = None
    juros_pendente_restaurar = None
    data_vencimento_restaurar = None
    if pgs and pgs[-1].get("tipo") == "quitacao":
        ultimo = pgs[-1]
        valor_estorno = float(ultimo.get("valor", 0) or 0)
        juros_total_restaurar = ultimo.get("juros_total_anterior")
        valor_total_restaurar = ultimo.get("valor_total_anterior")
        juros_pago_restaurar = ultimo.get("juros_pago_anterior")
        juros_pendente_restaurar = ultimo.get("juros_pendente_anterior")
        data_vencimento_restaurar = ultimo.get("data_vencimento_anterior")
        pgs.pop()
    # Se temos snapshot do juros_pago anterior, usa; senão estorna do atual
    if juros_pago_restaurar is not None:
        novo_juros_pago = round(float(juros_pago_restaurar), 2)
    else:
        novo_juros_pago = max(0.0, round(juros_pago_atual - valor_estorno, 2))

    # Se temos snapshot, usa. Senão, recalcula juros_total para o prazo padrão.
    if juros_total_restaurar is None:
        prazo = int(row.get("prazo_dias", 30) or 30)
        try:
            juros_total_restaurar = calcular_juros(
                float(row.get("valor_principal", 0) or 0),
                prazo,
                float(row.get("taxa", 0) or 0),
                row.get("tipo_juros", "simples"),
                row.get("periodo_taxa", "mensal"),
            )
        except Exception:
            juros_total_restaurar = row.get("juros_total", 0)
    if valor_total_restaurar is None:
        valor_total_restaurar = round(float(row.get("valor_principal", 0) or 0) + float(juros_total_restaurar), 2)

    updates = {
        "status": "aberto",
        "data_quitacao": None,
        "juros_pagamentos": pgs,
        "juros_pago": novo_juros_pago,
        "juros_total": round(float(juros_total_restaurar), 2),
        "valor_total": round(float(valor_total_restaurar), 2),
        "juros_pendente": round(float(juros_pendente_restaurar or 0), 2),
    }
    if data_vencimento_restaurar:
        updates["data_vencimento"] = data_vencimento_restaurar
    res = await db.emprestimos.update_one({"id": eid}, {"$set": updates})
    if res.matched_count == 0:
        raise HTTPException(404, "Empréstimo não encontrado")
    row.update(updates)
    return Emprestimo(**row)


@protected_router.post("/emprestimos/{eid}/zerar-pendente", response_model=Emprestimo)
async def zerar_juros_pendente(eid: str):
    """Zera o juros_pendente de um empréstimo. Útil para corrigir saldo
    quando o juros_pendente ficou acumulado após delete de rolagem antiga."""
    e = await db.emprestimos.find_one({"id": eid}, {"_id": 0})
    if not e:
        raise HTTPException(404, "Empréstimo não encontrado")
    await db.emprestimos.update_one({"id": eid}, {"$set": {"juros_pendente": 0.0}})
    updated = await db.emprestimos.find_one({"id": eid}, {"_id": 0})
    return Emprestimo(**updated)


@protected_router.delete("/emprestimos/{eid}")
async def delete_emprestimo(eid: str):
    res = await db.emprestimos.delete_one({"id": eid})
    if res.deleted_count == 0:
        raise HTTPException(404, "Empréstimo não encontrado")
    return {"ok": True}


# Dashboard
@protected_router.get("/dividas")
async def dividas():
    """Lista unificada de cheques abertos + empréstimos abertos ordenada por vencimento.

    Cada item inclui `juros_hoje` (juros do período + juros de mora pelos dias vencidos)
    e `valor_com_juros` (valor a receber hoje, com juros de mora se vencido).
    """
    ops = await db.operations.find({}, {"_id": 0}).to_list(5000)
    emps = await db.emprestimos.find({}, {"_id": 0}).to_list(5000)
    clients = await db.clients.find({}, {"_id": 0}).to_list(2000)
    tel_by_id = {c["id"]: c.get("telefone", "") for c in clients}

    today = _today_br()
    items = []
    for o in ops:
        for idx, ch in enumerate(o.get("cheques", [])):
            if ch.get("recebido"):
                continue
            venc = _parse_date(ch.get("vencimento"))
            dias_para_vencer = (venc - today).days
            dias_atraso = max(0, -dias_para_vencer)
            # Juros de mora pelo dias de atraso
            face = float(ch.get("valor", 0) or 0)
            juros_periodo = float(ch.get("juros", 0) or 0)
            juros_pago = float(ch.get("juros_pago", 0) or 0)
            juros_atraso = 0.0
            if dias_atraso > 0:
                try:
                    juros_atraso = calcular_juros(
                        face,
                        dias_atraso,
                        float(o.get("taxa", 0) or 0),
                        o.get("tipo_juros", "simples"),
                        o.get("periodo_taxa", "mensal"),
                    )
                except Exception:
                    juros_atraso = 0.0
            juros_hoje = round(juros_periodo + juros_atraso, 2)
            valor_com_juros = round(face + juros_atraso, 2)  # face já embute o juros do período
            items.append({
                "type": "cheque",
                "op_id": o.get("id"),
                "idx": idx,
                "id": f"{o.get('id')}-{idx}",
                "client_id": o.get("client_id"),
                "client_name": o.get("client_name") or "Sem cliente",
                "telefone": tel_by_id.get(o.get("client_id"), ""),
                "valor": face,
                "juros": juros_periodo,
                "juros_pago": juros_pago,
                "juros_atraso": round(juros_atraso, 2),
                "juros_hoje": juros_hoje,
                "valor_com_juros": valor_com_juros,
                "vencimento": ch.get("vencimento"),
                "dias_para_vencer": dias_para_vencer,
                "dias_atraso": dias_atraso,
                "vencido": dias_para_vencer < 0,
                "label": f"Cheque {ch.get('numero') or ''}".strip(),
                "observacao": ch.get("observacao", ""),
            })

    for e in emps:
        if e.get("status") != "aberto":
            continue
        venc = _parse_date(e.get("data_vencimento"))
        dias_para_vencer = (venc - today).days
        dias_atraso = max(0, -dias_para_vencer)
        principal = float(e.get("valor_principal", 0) or 0)
        juros_periodo = float(e.get("juros_total", 0) or 0)
        juros_pago = float(e.get("juros_pago", 0) or 0)
        juros_pendente = float(e.get("juros_pendente", 0) or 0)
        juros_atraso = 0.0
        if dias_atraso > 0:
            try:
                juros_atraso = calcular_juros(
                    principal,
                    dias_atraso,
                    float(e.get("taxa", 0) or 0),
                    e.get("tipo_juros", "simples"),
                    e.get("periodo_taxa", "mensal"),
                )
            except Exception:
                juros_atraso = 0.0
        # juros_hoje = juros original + juros_pendente (rolagens não pagas) + mora − juros já pago
        juros_hoje = round(juros_periodo + juros_pendente + juros_atraso - juros_pago, 2)
        if juros_hoje < 0:
            juros_hoje = 0.0
        valor_com_juros = round(principal + juros_hoje, 2)
        items.append({
            "type": "emprestimo",
            "id": e.get("id"),
            "client_id": e.get("client_id"),
            "client_name": e.get("client_name") or "Sem cliente",
            "telefone": tel_by_id.get(e.get("client_id"), ""),
            "valor": float(e.get("valor_total", 0) or 0),
            "principal": principal,
            "juros": juros_periodo,
            "juros_pago": juros_pago,
            "juros_atraso": round(juros_atraso, 2),
            "juros_hoje": juros_hoje,
            "valor_com_juros": valor_com_juros,
            "vencimento": e.get("data_vencimento"),
            "dias_para_vencer": dias_para_vencer,
            "dias_atraso": dias_atraso,
            "vencido": dias_para_vencer < 0,
            "label": f"Empréstimo · {e.get('prazo_dias')}d",
            "observacao": e.get("observacoes", ""),
        })

    items.sort(key=lambda x: (x["vencimento"], x["client_name"]))
    # Totais agora consideram valor_com_juros (que já inclui juros de mora)
    total_aberto = round(sum(i["valor_com_juros"] for i in items), 2)
    total_vencido = round(sum(i["valor_com_juros"] for i in items if i["vencido"]), 2)
    total_juros_hoje = round(sum(i["juros_hoje"] for i in items), 2)
    return {
        "total_aberto": total_aberto,
        "total_vencido": total_vencido,
        "total_juros_hoje": total_juros_hoje,
        "qtd": len(items),
        "items": items,
    }


# ---------- Movimentos (retirada, despesa, aporte) ----------
class Movimento(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    tipo: Literal["retirada", "despesa", "aporte"]
    valor: float
    descricao: Optional[str] = ""
    data: str = Field(default_factory=lambda: _today_br().isoformat())
    vencimento: Optional[str] = None  # despesa pode ter vencimento futuro
    pago: bool = True  # despesa pode ser cadastrada como "a pagar"
    data_pagamento: Optional[str] = None
    serie_id: Optional[str] = None  # agrupa parcelas/recorrências da mesma criação
    serie_tipo: Optional[Literal["fixo", "parcelado"]] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class MovimentoCreate(BaseModel):
    tipo: Literal["retirada", "despesa", "aporte"]
    valor: float
    descricao: Optional[str] = ""
    data: Optional[str] = None
    vencimento: Optional[str] = None
    pago: Optional[bool] = True
    repete: Optional[Literal["fixo", "parcelado"]] = None
    qtd_parcelas: Optional[int] = None
    meses_fixos: Optional[int] = 12  # quantos meses gerar quando fixo


def _add_months(iso_date: str, n: int) -> str:
    from datetime import date as _d
    y, m, d = [int(x) for x in iso_date.split("-")]
    m2 = m + n
    y2 = y + (m2 - 1) // 12
    m2 = ((m2 - 1) % 12) + 1
    # último dia do mês de destino
    import calendar
    last = calendar.monthrange(y2, m2)[1]
    d2 = min(d, last)
    return _d(y2, m2, d2).isoformat()


@protected_router.post("/movimentos", response_model=Movimento)
async def create_movimento(payload: MovimentoCreate, _gate: dict = Depends(_require_can_write)):
    pago = payload.pago if payload.pago is not None else True
    base_data = payload.data or _today_br().isoformat()
    base_venc = payload.vencimento or base_data

    # Modo "fixo" → gera N meses à frente (default 12). "parcelado" → gera N parcelas numeradas.
    # FIXO: primeira parcela com o valor; futuras com VALOR 0 (usuário edita cada mês).
    # PARCELADO: TODAS com o mesmo valor (vai parcelar realmente).
    if payload.repete and payload.tipo == "despesa":
        n = max(1, int(payload.qtd_parcelas or payload.meses_fixos or 12))
        serie_id = str(uuid.uuid4())
        primeiro = None
        for i in range(n):
            venc_i = _add_months(base_venc, i)
            desc = payload.descricao or ""
            if payload.repete == "parcelado":
                desc = f"{desc} {i+1}/{n}".strip()
            # Valor: parcelado mantém em todas; fixo só na primeira, futuras vão zeradas pra editar
            valor_i = round(payload.valor, 2) if (payload.repete == "parcelado" or i == 0) else 0.0
            m = Movimento(
                tipo=payload.tipo,
                valor=valor_i,
                descricao=desc,
                data=base_data if i == 0 else venc_i,
                vencimento=venc_i,
                pago=(pago if i == 0 else False),
                data_pagamento=(base_data if (pago and i == 0) else None),
                serie_id=serie_id,
                serie_tipo=payload.repete,
            )
            await db.movimentos.insert_one(m.dict())
            if i == 0:
                primeiro = m
        return primeiro

    m = Movimento(
        tipo=payload.tipo,
        valor=round(payload.valor, 2),
        descricao=payload.descricao or "",
        data=base_data,
        vencimento=payload.vencimento,
        pago=pago,
        data_pagamento=(base_data if pago else None),
    )
    await db.movimentos.insert_one(m.dict())
    return m


@protected_router.post("/movimentos/{mid}/pagar", response_model=Movimento)
async def pagar_movimento(mid: str):
    row = await db.movimentos.find_one({"id": mid}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Movimento não encontrado")
    today = _today_br().isoformat()
    await db.movimentos.update_one(
        {"id": mid},
        {"$set": {"pago": True, "data_pagamento": today, "data": today}},
    )
    row.update({"pago": True, "data_pagamento": today, "data": today})
    return Movimento(**row)


@protected_router.post("/movimentos/{mid}/desfazer-pagamento", response_model=Movimento)
async def desfazer_pagamento(mid: str):
    row = await db.movimentos.find_one({"id": mid}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Movimento não encontrado")
    await db.movimentos.update_one(
        {"id": mid},
        {"$set": {"pago": False, "data_pagamento": None}},
    )
    row.update({"pago": False, "data_pagamento": None})
    return Movimento(**row)


@protected_router.patch("/movimentos/{mid}", response_model=Movimento)
async def patch_movimento(mid: str, payload: dict):
    row = await db.movimentos.find_one({"id": mid}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Movimento não encontrado")
    allowed = {"valor", "descricao", "vencimento"}
    upd = {k: v for k, v in (payload or {}).items() if k in allowed and v is not None}
    if "valor" in upd:
        upd["valor"] = round(float(upd["valor"]), 2)
    if upd:
        await db.movimentos.update_one({"id": mid}, {"$set": upd})
        row.update(upd)
    return Movimento(**row)



@protected_router.get("/movimentos", response_model=List[Movimento])
async def list_movimentos():
    rows = await db.movimentos.find({}, {"_id": 0}).sort("data", -1).to_list(1000)
    return [Movimento(**r) for r in rows]


@protected_router.delete("/movimentos/{mid}")
async def delete_movimento(mid: str, escopo: Optional[str] = None):
    """
    escopo:
      - None (default): apaga apenas este movimento.
      - "futuras": apaga este + todos da mesma série com vencimento >= deste.
    """
    target = await db.movimentos.find_one({"id": mid}, {"_id": 0})
    if not target:
        raise HTTPException(404, "Movimento não encontrado")

    if escopo == "futuras" and target.get("serie_id"):
        venc_ref = target.get("vencimento") or target.get("data") or ""
        res = await db.movimentos.delete_many({
            "serie_id": target["serie_id"],
            "$or": [
                {"vencimento": {"$gte": venc_ref}},
                {"$and": [
                    {"vencimento": {"$in": [None, ""]}},
                    {"data": {"$gte": venc_ref}},
                ]},
            ],
        })
        return {"ok": True, "deleted": res.deleted_count}

    res = await db.movimentos.delete_one({"id": mid})
    if res.deleted_count == 0:
        raise HTTPException(404, "Movimento não encontrado")
    return {"ok": True, "deleted": 1}


# ----------------- NOTAS (Bloco de notas do Painel) -----------------
class Nota(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    titulo: Optional[str] = ""
    corpo: str = ""
    cor: Optional[str] = "amarelo"  # amarelo, verde, azul, rosa, cinza
    pinned: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class NotaCreate(BaseModel):
    titulo: Optional[str] = ""
    corpo: str = ""
    cor: Optional[str] = "amarelo"
    pinned: Optional[bool] = False


class NotaUpdate(BaseModel):
    titulo: Optional[str] = None
    corpo: Optional[str] = None
    cor: Optional[str] = None
    pinned: Optional[bool] = None


@protected_router.get("/notas", response_model=List[Nota])
async def list_notas():
    rows = await db.notas.find({}, {"_id": 0}).to_list(length=None)
    # ordena: pinned primeiro, depois mais recentes
    rows.sort(
        key=lambda n: (
            0 if n.get("pinned") else 1,
            -(int(("".join(c for c in (n.get("updated_at") or n.get("created_at") or "") if c.isdigit()) or "0")[:14] or "0")),
        )
    )
    return rows


@protected_router.post("/notas", response_model=Nota)
async def create_nota(payload: NotaCreate):
    if not (payload.corpo or "").strip() and not (payload.titulo or "").strip():
        raise HTTPException(400, "Nota vazia")
    n = Nota(
        titulo=(payload.titulo or "").strip(),
        corpo=(payload.corpo or "").strip(),
        cor=payload.cor or "amarelo",
        pinned=bool(payload.pinned or False),
    )
    await db.notas.insert_one(n.dict())
    return n


@protected_router.patch("/notas/{nid}", response_model=Nota)
async def update_nota(nid: str, payload: NotaUpdate):
    cur = await db.notas.find_one({"id": nid}, {"_id": 0})
    if not cur:
        raise HTTPException(404, "Nota não encontrada")
    updates: dict = {}
    if payload.titulo is not None:
        updates["titulo"] = payload.titulo.strip()
    if payload.corpo is not None:
        updates["corpo"] = payload.corpo.strip()
    if payload.cor is not None:
        updates["cor"] = payload.cor
    if payload.pinned is not None:
        updates["pinned"] = bool(payload.pinned)
    if updates:
        updates["updated_at"] = datetime.now(timezone.utc).isoformat()
        await db.notas.update_one({"id": nid}, {"$set": updates})
    new = await db.notas.find_one({"id": nid}, {"_id": 0})
    return new


@protected_router.delete("/notas/{nid}")
async def delete_nota(nid: str):
    res = await db.notas.delete_one({"id": nid})
    if res.deleted_count == 0:
        raise HTTPException(404, "Nota não encontrada")
    return {"ok": True}


# Dashboard
@protected_router.get("/devedores")
async def devedores():
    """Aggregate per-client open debt across cheques + emprestimos."""
    ops = await db.operations.find({}, {"_id": 0}).to_list(5000)
    emps = await db.emprestimos.find({}, {"_id": 0}).to_list(5000)
    clients = await db.clients.find({}, {"_id": 0}).to_list(2000)
    by_id_name = {c["id"]: c["nome"] for c in clients}

    agg: dict[str, dict] = {}

    def key_for(cid, cname):
        # Usa client_id quando existir, senão o nome
        return cid if cid else f"name:{cname or 'Sem cliente'}"

    for o in ops:
        cid = o.get("client_id")
        cname = o.get("client_name") or (by_id_name.get(cid) if cid else "") or "Sem cliente"
        for ch in o.get("cheques", []):
            if ch.get("recebido"):
                continue
            k = key_for(cid, cname)
            cur = agg.setdefault(k, {
                "client_id": cid,
                "client_name": cname,
                "telefone": "",
                "cheques_qtd": 0,
                "cheques_valor": 0.0,
                "emp_qtd": 0,
                "emp_valor": 0.0,
            })
            cur["cheques_qtd"] += 1
            cur["cheques_valor"] += ch.get("valor", 0)

    for e in emps:
        if e.get("status") != "aberto":
            continue
        cid = e.get("client_id")
        cname = e.get("client_name") or (by_id_name.get(cid) if cid else "") or "Sem cliente"
        k = key_for(cid, cname)
        cur = agg.setdefault(k, {
            "client_id": cid,
            "client_name": cname,
            "telefone": "",
            "cheques_qtd": 0,
            "cheques_valor": 0.0,
            "emp_qtd": 0,
            "emp_valor": 0.0,
        })
        cur["emp_qtd"] += 1
        cur["emp_valor"] += e.get("valor_principal", 0) + e.get("juros_total", 0) + e.get("juros_pendente", 0) - e.get("juros_pago", 0)

    # Enrich with telefone from clients collection
    tel_by_id = {c["id"]: c.get("telefone", "") for c in clients}
    for v in agg.values():
        if v.get("client_id"):
            v["telefone"] = tel_by_id.get(v["client_id"], "")

    items = []
    for v in agg.values():
        total = round(v["cheques_valor"] + v["emp_valor"], 2)
        if total <= 0:
            continue
        items.append({
            "client_id": v["client_id"],
            "client_name": v["client_name"],
            "telefone": v.get("telefone", ""),
            "cheques_qtd": v["cheques_qtd"],
            "cheques_valor": round(v["cheques_valor"], 2),
            "emp_qtd": v["emp_qtd"],
            "emp_valor": round(v["emp_valor"], 2),
            "total": total,
        })

    items.sort(key=lambda x: x["total"], reverse=True)
    total_devedores = round(sum(i["total"] for i in items), 2)
    return {
        "total_devedores": total_devedores,
        "qtd_clientes": len(items),
        "items": items,
    }


@protected_router.get("/dashboard")
async def dashboard():
    ops = await db.operations.find({}, {"_id": 0}).to_list(5000)
    emps = await db.emprestimos.find({}, {"_id": 0}).to_list(5000)

    # Cheques
    op_total_bruto = sum(o.get("total_bruto", 0) for o in ops)
    op_total_juros = sum(o.get("total_juros", 0) for o in ops)
    op_total_liquido = sum(o.get("total_liquido", 0) for o in ops)
    op_despesas = sum(o.get("despesa", 0) for o in ops)

    # Cheques recebidos (entraram no caixa pela face value)
    cheques_recebidos_face = 0.0
    cheques_aberto_face = 0.0
    cheques_aberto_liquido = 0.0
    cheques_recebidos_qtd = 0
    cheques_aberto_qtd = 0
    cheques_juros_pago = 0.0
    cheques_juros_pendente = 0.0  # Acumulado via rolagem "pagar no final"
    today_date = _today_br()
    # Cheques: modelo novo NÃO calcula mora diária. Mora pendente = juros_pendente acumulado.
    cheques_juros_atraso = 0.0
    emp_juros_atraso = 0.0
    cheques_juros_atraso_pendente = 0.0
    emp_juros_atraso_pendente = 0.0
    for o in ops:
        for ch in o.get("cheques", []):
            cheques_juros_pago += ch.get("juros_pago", 0) or 0
            if ch.get("recebido"):
                cheques_recebidos_face += ch.get("valor", 0)
                cheques_recebidos_qtd += 1
            else:
                cheques_aberto_face += ch.get("valor", 0)
                cheques_aberto_liquido += ch.get("liquido", 0) or 0
                cheques_aberto_qtd += 1
                # Acumula juros pendente (rolagem "pagar no final")
                cheques_juros_pendente += ch.get("juros_pendente", 0) or 0
                # Mora diária INFORMATIVA dos cheques vencidos (entra no "a receber")
                try:
                    venc_ch = _parse_date(ch.get("vencimento"))
                    dias_atraso_ch = max(0, (today_date - venc_ch).days)
                    if dias_atraso_ch > 0:
                        mora_ch = calcular_juros(
                            float(ch.get("valor", 0) or 0),
                            dias_atraso_ch,
                            float(o.get("taxa", 0) or 0),
                            o.get("tipo_juros", "simples"),
                            o.get("periodo_taxa", "mensal"),
                        )
                        cheques_juros_atraso += mora_ch
                        cheques_juros_atraso_pendente += mora_ch
                except Exception:
                    pass

    # Empréstimos
    emp_principal = sum(e.get("valor_principal", 0) for e in emps)
    emp_juros = sum(e.get("juros_total", 0) for e in emps)
    emp_despesas = sum(e.get("despesa", 0) for e in emps)
    emp_aberto_principal = sum(e.get("valor_principal", 0) for e in emps if e.get("status") == "aberto")
    emp_aberto_juros = sum(e.get("juros_total", 0) for e in emps if e.get("status") == "aberto")
    emp_quitado_total = sum(e.get("valor_total", 0) for e in emps if e.get("status") == "quitado")
    emp_quitado_juros = sum(e.get("juros_total", 0) for e in emps if e.get("status") == "quitado")
    emp_juros_pago = sum(e.get("juros_pago", 0) or 0 for e in emps)

    # Juros extra de empréstimos vencidos (proporcional aos dias além da data_vencimento)
    for e in emps:
        if e.get("status") != "aberto":
            continue
        try:
            venc_e = _parse_date(e.get("data_vencimento"))
            dias_atraso_e = max(0, (today_date - venc_e).days)
            if dias_atraso_e > 0:
                juros_atraso_e = calcular_juros(
                    float(e.get("valor_principal", 0) or 0),
                    dias_atraso_e,
                    float(e.get("taxa", 0) or 0),
                    e.get("tipo_juros", "simples"),
                    e.get("periodo_taxa", "mensal"),
                )
                emp_juros_atraso += juros_atraso_e
                # Mora pendente desse empréstimo
                juros_periodo_e = float(e.get("juros_total", 0) or 0)
                pago_e = float(e.get("juros_pago", 0) or 0)
                restante_total_e = max(0.0, (juros_periodo_e + juros_atraso_e) - pago_e)
                emp_juros_atraso_pendente += min(restante_total_e, juros_atraso_e)
        except Exception:
            pass

    juros_atraso_total = round(cheques_juros_atraso + emp_juros_atraso, 2)
    juros_atraso_pendente = round(cheques_juros_atraso_pendente + emp_juros_atraso_pendente, 2)

    capital_emprestado = round(op_total_liquido + emp_principal, 2)
    saldo_a_receber = round(cheques_aberto_face + emp_aberto_principal + emp_aberto_juros, 2)
    juros_pago_total = round(cheques_juros_pago + emp_juros_pago, 2)
    juros_total = round(op_total_juros + emp_quitado_juros + juros_pago_total, 2)
    juros_a_receber = round(emp_aberto_juros, 2)

    despesas_total = round(op_despesas + emp_despesas, 2)
    liquido_empresa = round(juros_total - despesas_total, 2)

    # SALDO DE CAIXA
    entradas_caixa = round(cheques_recebidos_face + emp_quitado_total + juros_pago_total, 2)
    saidas_caixa = round(op_total_liquido + emp_principal + despesas_total, 2)
    saldo_caixa = round(entradas_caixa - saidas_caixa, 2)

    # Movimentos (retirada / despesa / aporte)
    movs = await db.movimentos.find({}, {"_id": 0}).to_list(5000)
    mov_aporte = sum(m.get("valor", 0) for m in movs if m.get("tipo") == "aporte")
    mov_retirada = sum(m.get("valor", 0) for m in movs if m.get("tipo") == "retirada")
    # Despesas: só PAGAS afetam o saldo; despesas a pagar ficam apenas no relatório
    mov_despesa = sum(m.get("valor", 0) for m in movs if m.get("tipo") == "despesa" and m.get("pago", True))
    mov_despesa_a_pagar = sum(m.get("valor", 0) for m in movs if m.get("tipo") == "despesa" and not m.get("pago", True))

    # Capital REALMENTE na rua = cash que saiu (cheques pelo líquido + emp pelo principal)
    valor_emprestado_bruto = round(cheques_aberto_liquido + emp_aberto_principal, 2)
    # Valor a receber bruto = o que o cliente AINDA vai pagar (cheques pela face + emp pelo valor total)
    # + juros de atraso (mora) − o que já foi pago em juros parciais (não duplicar)
    emp_aberto_valor_total = sum(
        (e.get("valor_principal", 0) or 0) + (e.get("juros_total", 0) or 0)
        for e in emps if e.get("status") == "aberto"
    )
    emp_aberto_juros_pago_bruto = sum(e.get("juros_pago", 0) or 0 for e in emps if e.get("status") == "aberto")
    emp_aberto_juros_pendente_bruto = sum(e.get("juros_pendente", 0) or 0 for e in emps if e.get("status") == "aberto")
    # NO modelo novo de cheque: juros_pago é receita SEPARADA (entrou no caixa via rolagem "pagar agora")
    # — NÃO desconta do face. Cliente ainda deve o face inteiro + juros_pendente.
    # Por isso NÃO subtrai cheques_aberto_juros_pago do "a receber bruto" — só do empréstimo.
    valor_a_receber_bruto = round(
        cheques_aberto_face
        + cheques_juros_pendente
        + emp_aberto_valor_total
        + emp_aberto_juros_pendente_bruto
        + juros_atraso_total
        - emp_aberto_juros_pago_bruto,
        2,
    )
    if valor_a_receber_bruto < 0:
        valor_a_receber_bruto = 0.0

    # === SALDO DISPONÍVEL (regime de CAIXA — entradas reais vs saídas reais) ===
    # Cheques: damos `liquido` (face − juros) ao criar, recebemos `valor` (face) ao quitar.
    #          Juros parcial pago é dinheiro que entra antes do recebimento total.
    # Empréstimos: damos `valor_principal` ao criar, recebemos `juros_pago` ao longo
    #              do tempo, e o principal volta quando quitado.
    cheque_dado_total = 0.0
    cheque_recebido_total = 0.0
    for o in ops:
        for ch in o.get("cheques", []):
            cheque_dado_total += ch.get("liquido", 0) or 0
            cheque_recebido_total += ch.get("juros_pago", 0) or 0
            if ch.get("recebido"):
                cheque_recebido_total += ch.get("valor", 0) or 0

    emp_dado_total = 0.0
    emp_recebido_total = 0.0
    for e in emps:
        principal = e.get("valor_principal", 0) or 0
        emp_dado_total += principal
        emp_recebido_total += e.get("juros_pago", 0) or 0
        if e.get("status") == "quitado":
            emp_recebido_total += principal  # capital volta pro caixa

    # Saldo = entradas reais − saídas reais
    # Exemplo: empresta R$ 12.000 (juros R$ 600) → saldo = -R$ 12.000 (12k saiu, nada voltou)
    # Cliente paga só os juros → saldo = -R$ 11.400 (12k saiu, 600 voltou)
    # Cliente quita tudo (12.600) → saldo = +R$ 600 (12k saiu, 12.600 voltou = lucro de 600)
    saldo_disponivel = round(
        (mov_aporte or 0)
        + cheque_recebido_total
        + emp_recebido_total
        - cheque_dado_total
        - emp_dado_total
        - (mov_retirada or 0)
        - (mov_despesa or 0),
        2,
    )

    # Mês corrente
    now = datetime.now(timezone.utc)
    prefix = f"{now.year:04d}-{now.month:02d}"
    mes_ops = [o for o in ops if o.get("created_at", "").startswith(prefix)]
    mes_emps = [e for e in emps if e.get("created_at", "").startswith(prefix)]
    mes_juros = sum(o.get("total_juros", 0) for o in mes_ops) + sum(e.get("juros_total", 0) for e in mes_emps if e.get("status") == "quitado")
    mes_volume = sum(o.get("total_bruto", 0) for o in mes_ops) + sum(e.get("valor_principal", 0) for e in mes_emps)

    total_clients = await db.clients.count_documents({})

    # === JUROS CONSOLIDADO (cheques + empréstimos + juros de atraso/mora) ===
    # Total = juros original + juros_pendente + (cheques: juros_pago extra)
    # Empréstimos: juros_pago já está incluso em juros_pendente (rolagem agora incrementa ambos)
    # Cheques: juros_pago é receita SEPARADA (rolagem agora só incrementa juros_pago, não c.juros nem pendente)
    emp_aberto_juros_pendente = sum(e.get("juros_pendente", 0) or 0 for e in emps if e.get("status") == "aberto")
    # Juros realizado de cheques recebidos: o c.juros original VIRA RECEITA quando cheque é recebido
    cheques_juros_de_recebidos = sum(
        (ch.get("juros", 0) or 0)
        for o in ops for ch in o.get("cheques", [])
        if ch.get("recebido")
    )
    juros_total_consolidado = round(
        op_total_juros + cheques_juros_pendente + cheques_juros_pago + cheques_juros_atraso
        + emp_juros + emp_aberto_juros_pendente
        + juros_atraso_total,
        2,
    )
    # Recebido = juros que JÁ entrou no caixa
    # - cheques: c.juros_pago (rolagens pagar agora) + c.juros (de cheques recebidos = lucro realizado)
    # - empréstimos: juros_pago (rolagens pagar agora + quitações)
    juros_recebido_consolidado = round(cheques_juros_pago + cheques_juros_de_recebidos + emp_juros_pago, 2)
    # "A receber" = total acumulado − já recebido (cheques NÃO subtrai juros_pago pq é receita separada)
    emp_aberto_juros_pago = sum(e.get("juros_pago", 0) or 0 for e in emps if e.get("status") == "aberto")
    emp_a_receber_juros = max(0.0, round(emp_aberto_juros + emp_aberto_juros_pendente + emp_juros_atraso - emp_aberto_juros_pago, 2))
    ch_a_receber_juros = sum(
        max(0.0, (ch.get("juros", 0) or 0) + (ch.get("juros_pendente", 0) or 0))
        for o in ops for ch in o.get("cheques", [])
        if not ch.get("recebido")
    ) + cheques_juros_atraso  # adiciona mora informativa dos vencidos
    juros_a_receber_consolidado = round(ch_a_receber_juros + emp_a_receber_juros, 2)
    # A receber bruto já foi calculado no bloco acima (cheques pela face + emp pelo valor_total + juros de atraso)

    return {
        # capital
        "capital_emprestado": capital_emprestado,
        "saldo_a_receber": saldo_a_receber,
        "juros_total": juros_total,
        "juros_a_receber": juros_a_receber,
        "despesas_total": despesas_total,
        "liquido_empresa": liquido_empresa,
        # caixa
        "saldo_caixa": saldo_caixa,
        "entradas_caixa": entradas_caixa,
        "saidas_caixa": saidas_caixa,
        # novas métricas focadas no usuário
        "valor_emprestado_bruto": valor_emprestado_bruto,
        "valor_a_receber_bruto": valor_a_receber_bruto,
        "saldo_disponivel": saldo_disponivel,
        "mov_aporte": round(mov_aporte, 2),
        "mov_retirada": round(mov_retirada, 2),
        "mov_despesa": round(mov_despesa, 2),
        "mov_despesa_a_pagar": round(mov_despesa_a_pagar, 2),
        # cheques breakdown
        "cheques_operado": round(op_total_bruto, 2),
        "cheques_juros": round(op_total_juros, 2),
        "cheques_liquido": round(op_total_liquido, 2),
        "cheques_qtd": len(ops),
        "cheques_recebidos_face": round(cheques_recebidos_face, 2),
        "cheques_recebidos_qtd": cheques_recebidos_qtd,
        "emp_quitado_total": round(emp_quitado_total, 2),
        "emp_quitado_juros": round(emp_quitado_juros, 2),
        "emp_quitado_qtd": sum(1 for e in emps if e.get("status") == "quitado"),
        "cheques_aberto_face": round(cheques_aberto_face, 2),
        "cheques_aberto_qtd": cheques_aberto_qtd,
        # empréstimos
        "emprestimos_principal": round(emp_principal, 2),
        "emprestimos_juros": round(emp_juros, 2),
        "emprestimos_qtd": len(emps),
        "emprestimos_abertos": sum(1 for e in emps if e.get("status") == "aberto"),
        # mês
        "mes_volume": round(mes_volume, 2),
        "mes_juros": round(mes_juros, 2),
        "mes_operacoes": len(mes_ops) + len(mes_emps),
        "total_clientes": total_clients,
        # === JUROS CONSOLIDADO ===
        "juros_total_consolidado": juros_total_consolidado,
        "juros_recebido_consolidado": juros_recebido_consolidado,
        "juros_a_receber_consolidado": juros_a_receber_consolidado,
        # Juros de atraso (mora) gerado dia-a-dia das dívidas vencidas (já incluído nos consolidados)
        "juros_atraso_total": juros_atraso_total,
        "juros_atraso_pendente": juros_atraso_pendente,
        "cheques_juros_atraso": round(cheques_juros_atraso, 2),
        "emprestimos_juros_atraso": round(emp_juros_atraso, 2),
        "cheques_juros_atraso_pendente": round(cheques_juros_atraso_pendente, 2),
        "emprestimos_juros_atraso_pendente": round(emp_juros_atraso_pendente, 2),
    }


# Mount protected (tenant-scoped) router into api_router so the /api prefix applies.
api_router.include_router(protected_router)
app.include_router(api_router)


# ---------- Push Notifications ----------
class RegisterPushBody(BaseModel):
    user_id: str
    platform: str
    device_token: str


@protected_router.post("/register-push", status_code=201)
async def register_push(body: RegisterPushBody):
    try:
        resp = await _push_client.post("/api/v1/push/users/register", json=body.model_dump())
    except Exception as e:
        logger.warning(f"Push register failed: {e}")
        raise HTTPException(502, "Push provider unavailable")
    if resp.status_code == 401:
        raise HTTPException(500, "EMERGENT_PUSH_KEY missing or invalid")
    if resp.status_code >= 500:
        raise HTTPException(502, "Push provider unavailable")
    resp.raise_for_status()
    return {"status": "registered"}


async def send_push(recipients: List[str], data: dict, idempotency_key: Optional[str] = None) -> None:
    if not recipients:
        return
    if len(recipients) > 100:
        raise ValueError("max 100 recipients per /trigger call")
    if "title" not in data or "message" not in data:
        raise ValueError("data must include title and message")
    payload: dict = {"recipients": recipients, "data": data}
    if idempotency_key:
        payload["$idempotency_key"] = idempotency_key
    resp = await _push_client.post("/api/v1/push/trigger", json=payload)
    if resp.status_code >= 500:
        raise HTTPException(502, "Push provider unavailable")
    resp.raise_for_status()


@protected_router.post("/notify-due")
async def notify_due(user_id: str):
    """Envia push pra um usuário específico sobre cheques/empréstimos/despesas que vencem HOJE,
    + um resumo do dia. Chamado pelo scheduler diário OU manualmente.

    NÃO envia notificação no dia ANTERIOR (1 dia antes) — somente no dia do vencimento.
    """
    today = _today_br()
    # Multi-tenant: usa o contexto do user_id explicitamente
    ops = await _raw_db.operations.find({"user_id": user_id}, {"_id": 0}).to_list(5000)
    emps = await _raw_db.emprestimos.find({"user_id": user_id}, {"_id": 0}).to_list(5000)
    movs = await _raw_db.movimentos.find({"user_id": user_id, "tipo": "despesa", "pago": False}, {"_id": 0}).to_list(5000)

    sent = 0

    # Lista do que vence hoje pra montar o resumo
    cheques_hoje: list = []
    emps_hoje: list = []
    desp_hoje: list = []

    for o in ops:
        for ch in o.get("cheques", []):
            if ch.get("recebido"):
                continue
            try:
                venc = _parse_date(ch.get("vencimento"))
            except Exception:
                continue
            if venc == today:
                cheques_hoje.append({"cliente": o.get("client_name", ""), "valor": ch.get("valor", 0)})
                await _safe_push(
                    user_id,
                    "Cheque vence hoje!",
                    f"{o.get('client_name','')} · R$ {ch.get('valor',0):.2f}".replace(".", ","),
                )
                sent += 1

    for e in emps:
        if e.get("status") != "aberto":
            continue
        try:
            venc = _parse_date(e.get("data_vencimento"))
        except Exception:
            continue
        if venc == today:
            emps_hoje.append({"cliente": e.get("client_name", ""), "valor": e.get("valor_total", 0)})
            await _safe_push(
                user_id,
                "Empréstimo vence hoje!",
                f"{e.get('client_name','')} · R$ {e.get('valor_total',0):.2f}".replace(".", ","),
            )
            sent += 1

    for m in movs:
        try:
            venc = _parse_date(m.get("vencimento") or m.get("data"))
        except Exception:
            continue
        if venc == today:
            desp_hoje.append({"desc": m.get("descricao", ""), "valor": m.get("valor", 0)})
            await _safe_push(
                user_id,
                "Despesa vence hoje",
                f"{m.get('descricao','(sem descrição)')} · R$ {m.get('valor',0):.2f}".replace(".", ","),
            )
            sent += 1

    # Resumo diário: 1 notificação consolidando tudo
    total_itens = len(cheques_hoje) + len(emps_hoje) + len(desp_hoje)
    if total_itens > 0:
        total_a_receber = sum(c["valor"] for c in cheques_hoje) + sum(e["valor"] for e in emps_hoje)
        total_a_pagar = sum(d["valor"] for d in desp_hoje)
        partes: list = []
        if cheques_hoje:
            partes.append(f"{len(cheques_hoje)} cheque(s)")
        if emps_hoje:
            partes.append(f"{len(emps_hoje)} empréstimo(s)")
        if desp_hoje:
            partes.append(f"{len(desp_hoje)} despesa(s)")
        msg_partes = " · ".join(partes)
        if total_a_receber > 0:
            msg_partes += f" · A receber: R$ {total_a_receber:.2f}".replace(".", ",")
        if total_a_pagar > 0:
            msg_partes += f" · A pagar: R$ {total_a_pagar:.2f}".replace(".", ",")
        await _safe_push(user_id, "Resumo do dia · Juro.SA", msg_partes)
        sent += 1

    return {"sent": sent, "cheques": len(cheques_hoje), "emprestimos": len(emps_hoje), "despesas": len(desp_hoje)}


@protected_router.post("/notify-summary")
async def notify_summary(user_id: str):
    """Devolve o resumo do dia (mesmos dados que notify_due) SEM enviar push.
    Usado pelo app pra mostrar o banner ao abrir."""
    today = _today_br()
    ops = await _raw_db.operations.find({"user_id": user_id}, {"_id": 0}).to_list(5000)
    emps = await _raw_db.emprestimos.find({"user_id": user_id}, {"_id": 0}).to_list(5000)
    movs = await _raw_db.movimentos.find({"user_id": user_id, "tipo": "despesa", "pago": False}, {"_id": 0}).to_list(5000)

    cheques_hoje = 0
    emps_hoje_q = 0
    desp_hoje_q = 0
    total_a_receber = 0.0
    total_a_pagar = 0.0
    for o in ops:
        for ch in o.get("cheques", []):
            if ch.get("recebido"):
                continue
            try:
                if _parse_date(ch.get("vencimento")) == today:
                    cheques_hoje += 1
                    total_a_receber += float(ch.get("valor", 0))
            except Exception:
                pass
    for e in emps:
        if e.get("status") != "aberto":
            continue
        try:
            if _parse_date(e.get("data_vencimento")) == today:
                emps_hoje_q += 1
                total_a_receber += float(e.get("valor_total", 0))
        except Exception:
            pass
    for m in movs:
        try:
            if _parse_date(m.get("vencimento") or m.get("data")) == today:
                desp_hoje_q += 1
                total_a_pagar += float(m.get("valor", 0))
        except Exception:
            pass
    return {
        "today": today.isoformat(),
        "cheques_hoje": cheques_hoje,
        "emprestimos_hoje": emps_hoje_q,
        "despesas_hoje": desp_hoje_q,
        "total_a_receber": round(total_a_receber, 2),
        "total_a_pagar": round(total_a_pagar, 2),
    }


async def _safe_push(user_id: str, title: str, message: str):
    try:
        await send_push([user_id], {"title": title, "message": message})
    except Exception as e:
        logger.warning(f"Push send failed: {e}")

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    # Permitir preview Emergent, Vercel, domínio próprio e ferramentas locais/apps nativos.
    # Regex cobre qualquer subdomínio de vercel.app, netlify.app, emergentagent.com e
    # também emergent-com.vercel.app / jurosa-com.vercel.app; capacitor/native app URLs também.
    allow_origin_regex=r"^(https?://localhost(:\d+)?|https?://127\.0\.0\.1(:\d+)?|https?://.*\.vercel\.app|https?://.*\.netlify\.app|https?://.*\.emergentagent\.com|https?://jurosa\.com\.br|https?://www\.jurosa\.com\.br|capacitor://.*|file://.*|http://192\.168\.\d+\.\d+(:\d+)?)$",
    allow_origins=[
        "https://jurosa-com.vercel.app",
        "https://jurosa.com.br",
        "https://www.jurosa.com.br",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


@app.on_event("startup")
async def _create_indexes():
    try:
        await _raw_db.users.create_index("email", unique=True)
        await _raw_db.users.create_index("user_id", unique=True)
        await _raw_db.user_sessions.create_index("session_token", unique=True)
        await _raw_db.user_sessions.create_index("user_id")
        await _raw_db.clients.create_index("user_id")
        await _raw_db.operations.create_index("user_id")
        await _raw_db.emprestimos.create_index("user_id")
        await _raw_db.movimentos.create_index("user_id")
        await _raw_db.payments.create_index([("user_id", 1), ("created_at", -1)])
    except Exception as e:
        logger.warning(f"index creation failed: {e}")

    # Migração automática de backup (executa uma vez por usuário, se o arquivo existir)
    try:
        import json
        backup_path = "/app/backend/_user_backup_adriano.json"
        if os.path.exists(backup_path):
            with open(backup_path, "r") as f:
                bundle = json.load(f)
            target_email = bundle.get("email")
            target_user = await _raw_db.users.find_one({"email": target_email}, {"_id": 0})
            if target_user:
                uid = target_user["user_id"]
                # Só importa se conta tiver ZERO operações (evita duplicar)
                already_has = await _raw_db.operations.count_documents({"user_id": uid})
                if already_has == 0:
                    counts = {}
                    for col in ["clients", "operations", "emprestimos", "movimentos", "notas"]:
                        docs = bundle.get(col, [])
                        # Substitui user_id pra apontar pro user de produção
                        for d in docs:
                            d["user_id"] = uid
                            d.pop("_id", None)
                        if docs:
                            await _raw_db[col].insert_many(docs)
                        counts[col] = len(docs)
                    logger.info(f"[migration] imported {counts} for {target_email} -> {uid}")
                else:
                    logger.info(f"[migration] skipped: {target_email} already has {already_has} operations")
            else:
                logger.info(f"[migration] skipped: user {target_email} not found")
    except Exception as e:
        logger.warning(f"[migration] failed: {e}")

    # Auto-promove a "owner/vitalicio" todos os emails em OWNER_EMAIL.
    # Roda toda vez que o backend sobe — garante consistencia entre preview e
    # producao mesmo que os dados do usuario tenham vindo de outro ambiente.
    try:
        from datetime import datetime, timezone, timedelta
        raw_owners = os.environ.get("OWNER_EMAIL", "")
        owner_emails = [e.strip().lower() for e in raw_owners.split(",") if e.strip()]
        if owner_emails:
            far_future = (datetime.now(timezone.utc) + timedelta(days=3650)).isoformat()
            r = await _raw_db.users.update_many(
                {"email": {"$in": owner_emails}},
                {"$set": {
                    "is_admin": True,
                    "trial_ends_at": far_future,
                }}
            )
            if r.modified_count:
                logger.info(f"[startup] promoted {r.modified_count} owner(s) to is_admin=True: {owner_emails}")
    except Exception as e:
        logger.warning(f"[startup] owner auto-promote failed: {e}")

    # Scheduler diário (08:00 BRT) — envia push do dia pra todos os usuários cadastrados
    try:
        from apscheduler.schedulers.asyncio import AsyncIOScheduler
        from apscheduler.triggers.cron import CronTrigger
        global _scheduler
        _scheduler = AsyncIOScheduler(timezone=TZ_BR)

        async def _push_daily_for_all():
            try:
                users = await _raw_db.users.find({}, {"_id": 0, "user_id": 1}).to_list(5000)
                logger.info(f"[scheduler] daily push run: {len(users)} users")
                for u in users:
                    uid = u.get("user_id")
                    if not uid:
                        continue
                    try:
                        await notify_due(user_id=uid)
                    except Exception as inner:
                        logger.warning(f"[scheduler] notify_due failed for {uid}: {inner}")
            except Exception as e:
                logger.warning(f"[scheduler] daily run failed: {e}")

        _scheduler.add_job(
            _push_daily_for_all,
            CronTrigger(hour=8, minute=0, timezone=TZ_BR),
            id="daily_push_8am_br",
            replace_existing=True,
        )
        _scheduler.start()
        logger.info("[scheduler] daily push scheduled for 08:00 BRT")
    except Exception as e:
        logger.warning(f"[scheduler] startup failed: {e}")


_scheduler = None


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
