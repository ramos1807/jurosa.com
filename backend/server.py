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
from datetime import datetime, timezone, date, timedelta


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
    vencimento: str  # ISO YYYY-MM-DD
    dias: int = 0
    juros: float = 0.0
    liquido: float = 0.0
    recebido: bool = False
    data_recebimento: Optional[str] = None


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
    valor_total: float       # principal + juros (cliente devolve no vencimento)
    despesa: float = 0.0
    observacoes: Optional[str] = ""
    status: Literal["aberto", "quitado"] = "aberto"
    data_quitacao: Optional[str] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# ---------- Helpers ----------
def _parse_date(s: str) -> date:
    try:
        return datetime.fromisoformat(s).date() if "T" in s else datetime.strptime(s, "%Y-%m-%d").date()
    except (ValueError, TypeError):
        return datetime.now(timezone.utc).date()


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
    return {"message": "JUROS API"}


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


# Operações (Troca de Cheques)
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


@api_router.post("/operations", response_model=Operacao)
async def create_operation(payload: OperacaoCreate):
    base = _parse_date(payload.data_operacao) if payload.data_operacao else datetime.now(timezone.utc).date()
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


@api_router.post("/operations/{op_id}/cheques/{idx}/receber", response_model=Operacao)
async def receber_cheque(op_id: str, idx: int):
    row = await db.operations.find_one({"id": op_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Operação não encontrada")
    cheques = row.get("cheques", [])
    if idx < 0 or idx >= len(cheques):
        raise HTTPException(404, "Cheque inexistente")
    cheques[idx]["recebido"] = True
    cheques[idx]["data_recebimento"] = datetime.now(timezone.utc).date().isoformat()
    await db.operations.update_one({"id": op_id}, {"$set": {"cheques": cheques}})
    row["cheques"] = cheques
    return Operacao(**row)


@api_router.post("/operations/{op_id}/cheques/{idx}/devolver", response_model=Operacao)
async def devolver_cheque(op_id: str, idx: int):
    row = await db.operations.find_one({"id": op_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Operação não encontrada")
    cheques = row.get("cheques", [])
    if idx < 0 or idx >= len(cheques):
        raise HTTPException(404, "Cheque inexistente")
    cheques[idx]["recebido"] = False
    cheques[idx]["data_recebimento"] = None
    await db.operations.update_one({"id": op_id}, {"$set": {"cheques": cheques}})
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


@api_router.post("/emprestimos/calc")
async def calc_emprestimo(req: EmprestimoCalcRequest):
    base = _parse_date(req.data_emprestimo) if req.data_emprestimo else datetime.now(timezone.utc).date()
    venc = base + timedelta(days=req.prazo_dias)
    juros = calcular_juros(req.valor_principal, req.prazo_dias, req.taxa, req.tipo_juros, req.periodo_taxa)
    return {
        "valor_principal": round(req.valor_principal, 2),
        "juros_total": juros,
        "valor_total": round(req.valor_principal + juros, 2),
        "data_vencimento": venc.isoformat(),
        "prazo_dias": req.prazo_dias,
    }


@api_router.post("/emprestimos", response_model=Emprestimo)
async def create_emprestimo(payload: EmprestimoCreate):
    base = _parse_date(payload.data_emprestimo) if payload.data_emprestimo else datetime.now(timezone.utc).date()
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


@api_router.get("/emprestimos", response_model=List[Emprestimo])
async def list_emprestimos():
    rows = await db.emprestimos.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return [Emprestimo(**r) for r in rows]


@api_router.get("/emprestimos/{eid}", response_model=Emprestimo)
async def get_emprestimo(eid: str):
    row = await db.emprestimos.find_one({"id": eid}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Empréstimo não encontrado")
    return Emprestimo(**row)


@api_router.post("/emprestimos/{eid}/quitar", response_model=Emprestimo)
async def quitar_emprestimo(eid: str):
    now = datetime.now(timezone.utc).date().isoformat()
    res = await db.emprestimos.update_one(
        {"id": eid},
        {"$set": {"status": "quitado", "data_quitacao": now}},
    )
    if res.matched_count == 0:
        raise HTTPException(404, "Empréstimo não encontrado")
    row = await db.emprestimos.find_one({"id": eid}, {"_id": 0})
    return Emprestimo(**row)


@api_router.post("/emprestimos/{eid}/reabrir", response_model=Emprestimo)
async def reabrir_emprestimo(eid: str):
    res = await db.emprestimos.update_one(
        {"id": eid},
        {"$set": {"status": "aberto", "data_quitacao": None}},
    )
    if res.matched_count == 0:
        raise HTTPException(404, "Empréstimo não encontrado")
    row = await db.emprestimos.find_one({"id": eid}, {"_id": 0})
    return Emprestimo(**row)


@api_router.delete("/emprestimos/{eid}")
async def delete_emprestimo(eid: str):
    res = await db.emprestimos.delete_one({"id": eid})
    if res.deleted_count == 0:
        raise HTTPException(404, "Empréstimo não encontrado")
    return {"ok": True}


# Dashboard
@api_router.get("/devedores")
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
        cur["emp_valor"] += e.get("valor_principal", 0) + e.get("juros_total", 0)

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


@api_router.get("/dashboard")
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
    cheques_recebidos_qtd = 0
    cheques_aberto_qtd = 0
    for o in ops:
        for ch in o.get("cheques", []):
            if ch.get("recebido"):
                cheques_recebidos_face += ch.get("valor", 0)
                cheques_recebidos_qtd += 1
            else:
                cheques_aberto_face += ch.get("valor", 0)
                cheques_aberto_qtd += 1

    # Empréstimos
    emp_principal = sum(e.get("valor_principal", 0) for e in emps)
    emp_juros = sum(e.get("juros_total", 0) for e in emps)
    emp_despesas = sum(e.get("despesa", 0) for e in emps)
    emp_aberto_principal = sum(e.get("valor_principal", 0) for e in emps if e.get("status") == "aberto")
    emp_aberto_juros = sum(e.get("juros_total", 0) for e in emps if e.get("status") == "aberto")
    emp_quitado_total = sum(e.get("valor_total", 0) for e in emps if e.get("status") == "quitado")
    emp_quitado_juros = sum(e.get("juros_total", 0) for e in emps if e.get("status") == "quitado")

    capital_emprestado = round(op_total_liquido + emp_principal, 2)
    saldo_a_receber = round(cheques_aberto_face + emp_aberto_principal + emp_aberto_juros, 2)
    juros_total = round(op_total_juros + emp_quitado_juros, 2)
    juros_a_receber = round(emp_aberto_juros, 2)

    despesas_total = round(op_despesas + emp_despesas, 2)
    liquido_empresa = round(juros_total - despesas_total, 2)

    # SALDO DE CAIXA
    # Entradas: cheques recebidos (face) + empréstimos quitados (principal+juros)
    # Saídas: líquido pago em cheques + principal emprestado + todas despesas
    entradas_caixa = round(cheques_recebidos_face + emp_quitado_total, 2)
    saidas_caixa = round(op_total_liquido + emp_principal + despesas_total, 2)
    saldo_caixa = round(entradas_caixa - saidas_caixa, 2)

    # Mês corrente
    now = datetime.now(timezone.utc)
    prefix = f"{now.year:04d}-{now.month:02d}"
    mes_ops = [o for o in ops if o.get("created_at", "").startswith(prefix)]
    mes_emps = [e for e in emps if e.get("created_at", "").startswith(prefix)]
    mes_juros = sum(o.get("total_juros", 0) for o in mes_ops) + sum(e.get("juros_total", 0) for e in mes_emps if e.get("status") == "quitado")
    mes_volume = sum(o.get("total_bruto", 0) for o in mes_ops) + sum(e.get("valor_principal", 0) for e in mes_emps)

    total_clients = await db.clients.count_documents({})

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
        # cheques breakdown
        "cheques_operado": round(op_total_bruto, 2),
        "cheques_juros": round(op_total_juros, 2),
        "cheques_liquido": round(op_total_liquido, 2),
        "cheques_qtd": len(ops),
        "cheques_recebidos_face": round(cheques_recebidos_face, 2),
        "cheques_recebidos_qtd": cheques_recebidos_qtd,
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
