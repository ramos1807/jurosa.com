from fastapi import FastAPI, APIRouter, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional, Literal
import uuid
from datetime import datetime, timezone, date


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

app = FastAPI()
api_router = APIRouter(prefix="/api")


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
    valor: float
    vencimento: str  # ISO date string YYYY-MM-DD
    dias: int = 0
    juros: float = 0.0
    liquido: float = 0.0


class OperacaoCreate(BaseModel):
    client_id: Optional[str] = None
    client_name: Optional[str] = ""
    cheques: List[Cheque]
    tipo_juros: Literal["simples", "composto"] = "simples"
    taxa: float  # percentual ex 5.0
    periodo_taxa: Literal["mensal", "diaria"] = "mensal"
    data_operacao: Optional[str] = None  # YYYY-MM-DD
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
    observacoes: Optional[str] = ""
    total_bruto: float
    total_juros: float
    total_liquido: float
    dias_medio: float
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# ---------- Calculation helpers ----------
def _parse_date(s: str) -> date:
    return datetime.fromisoformat(s).date() if "T" in s else datetime.strptime(s, "%Y-%m-%d").date()


def calcular_cheque(valor: float, dias: int, taxa: float, tipo_juros: str, periodo_taxa: str) -> dict:
    """Retorna dict com juros, liquido. taxa em percent (5.0 = 5%)."""
    if dias < 0:
        dias = 0
    # Taxa diária equivalente
    if periodo_taxa == "mensal":
        taxa_mensal = taxa / 100.0
        if tipo_juros == "simples":
            # juros simples mensal pro-rata diário
            juros = valor * taxa_mensal * (dias / 30.0)
        else:
            # composto: valor * ((1+i)^(d/30) - 1)
            fator = (1 + taxa_mensal) ** (dias / 30.0)
            juros = valor * (fator - 1)
    else:  # diaria
        taxa_diaria = taxa / 100.0
        if tipo_juros == "simples":
            juros = valor * taxa_diaria * dias
        else:
            fator = (1 + taxa_diaria) ** dias
            juros = valor * (fator - 1)
    juros = round(juros, 2)
    liquido = round(valor - juros, 2)
    return {"juros": juros, "liquido": liquido}


# ---------- Routes ----------
@api_router.get("/")
async def root():
    return {"message": "Troca de Cheques API"}


# Clients
@api_router.post("/clients", response_model=Client)
async def create_client(payload: ClientCreate):
    c = Client(**payload.dict())
    await db.clients.insert_one(c.dict())
    return c


@api_router.get("/clients", response_model=List[Client])
async def list_clients():
    rows = await db.clients.find({}, {"_id": 0}).sort("nome", 1).to_list(1000)
    return [Client(**r) for r in rows]


@api_router.delete("/clients/{client_id}")
async def delete_client(client_id: str):
    res = await db.clients.delete_one({"id": client_id})
    if res.deleted_count == 0:
        raise HTTPException(404, "Cliente não encontrado")
    return {"ok": True}


# Operações
class CalcRequest(BaseModel):
    cheques: List[Cheque]
    tipo_juros: Literal["simples", "composto"] = "simples"
    taxa: float
    periodo_taxa: Literal["mensal", "diaria"] = "mensal"
    data_operacao: Optional[str] = None


@api_router.post("/calc")
async def calc_preview(req: CalcRequest):
    base = _parse_date(req.data_operacao) if req.data_operacao else datetime.now(timezone.utc).date()
    cheques_out = []
    total_bruto = 0.0
    total_juros = 0.0
    total_dias_valor = 0.0  # soma(valor*dias) para média ponderada
    for ch in req.cheques:
        venc = _parse_date(ch.vencimento)
        dias = (venc - base).days
        if dias < 0:
            dias = 0
        r = calcular_cheque(ch.valor, dias, req.taxa, req.tipo_juros, req.periodo_taxa)
        out = ch.dict()
        out["dias"] = dias
        out["juros"] = r["juros"]
        out["liquido"] = r["liquido"]
        cheques_out.append(out)
        total_bruto += ch.valor
        total_juros += r["juros"]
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


@api_router.post("/operations", response_model=Operacao)
async def create_operation(payload: OperacaoCreate):
    base = _parse_date(payload.data_operacao) if payload.data_operacao else datetime.now(timezone.utc).date()
    enriched_cheques: List[Cheque] = []
    total_bruto = 0.0
    total_juros = 0.0
    total_dias_valor = 0.0
    for ch in payload.cheques:
        venc = _parse_date(ch.vencimento)
        dias = (venc - base).days
        if dias < 0:
            dias = 0
        r = calcular_cheque(ch.valor, dias, payload.taxa, payload.tipo_juros, payload.periodo_taxa)
        enriched_cheques.append(Cheque(
            numero=ch.numero or "",
            banco=ch.banco or "",
            valor=ch.valor,
            vencimento=ch.vencimento,
            dias=dias,
            juros=r["juros"],
            liquido=r["liquido"],
        ))
        total_bruto += ch.valor
        total_juros += r["juros"]
        total_dias_valor += ch.valor * dias

    total_liquido = round(total_bruto - total_juros, 2)
    dias_medio = round(total_dias_valor / total_bruto, 1) if total_bruto > 0 else 0.0

    op = Operacao(
        client_id=payload.client_id,
        client_name=payload.client_name or "",
        cheques=enriched_cheques,
        tipo_juros=payload.tipo_juros,
        taxa=payload.taxa,
        periodo_taxa=payload.periodo_taxa,
        data_operacao=base.isoformat(),
        observacoes=payload.observacoes or "",
        total_bruto=round(total_bruto, 2),
        total_juros=round(total_juros, 2),
        total_liquido=total_liquido,
        dias_medio=dias_medio,
    )
    await db.operations.insert_one(op.dict())
    return op


@api_router.get("/operations", response_model=List[Operacao])
async def list_operations():
    rows = await db.operations.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return [Operacao(**r) for r in rows]


@api_router.get("/operations/{op_id}", response_model=Operacao)
async def get_operation(op_id: str):
    row = await db.operations.find_one({"id": op_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Operação não encontrada")
    return Operacao(**row)


@api_router.delete("/operations/{op_id}")
async def delete_operation(op_id: str):
    res = await db.operations.delete_one({"id": op_id})
    if res.deleted_count == 0:
        raise HTTPException(404, "Operação não encontrada")
    return {"ok": True}


@api_router.get("/dashboard")
async def dashboard():
    ops = await db.operations.find({}, {"_id": 0}).to_list(5000)
    total_operado = sum(o.get("total_bruto", 0) for o in ops)
    total_juros = sum(o.get("total_juros", 0) for o in ops)
    total_liquido = sum(o.get("total_liquido", 0) for o in ops)
    total_ops = len(ops)
    total_clients = await db.clients.count_documents({})

    # Mês atual
    now = datetime.now(timezone.utc)
    mes_ops = [o for o in ops if o.get("created_at", "").startswith(f"{now.year:04d}-{now.month:02d}")]
    mes_total = sum(o.get("total_bruto", 0) for o in mes_ops)
    mes_juros = sum(o.get("total_juros", 0) for o in mes_ops)

    return {
        "total_operado": round(total_operado, 2),
        "total_juros": round(total_juros, 2),
        "total_liquido": round(total_liquido, 2),
        "total_operacoes": total_ops,
        "total_clientes": total_clients,
        "mes_total": round(mes_total, 2),
        "mes_juros": round(mes_juros, 2),
        "mes_operacoes": len(mes_ops),
    }


app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
