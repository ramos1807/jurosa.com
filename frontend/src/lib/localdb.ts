// Local-only data store (offline-first). Mirrors the backend API shape but uses
// AsyncStorage as the single source of truth. Everything runs on-device.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { estaVencido, inicioEmprestimo, jurosAteHoje, jurosDoMes } from "@/src/lib/cobranca";

// =================================================================
//  Types (keep in sync with api.ts)
// =================================================================
export type Cheque = {
  numero?: string;
  banco?: string;
  observacao?: string;
  valor: number;
  vencimento: string;
  dias?: number;
  juros?: number;
  liquido?: number;
  recebido?: boolean;
  data_recebimento?: string | null;
  juros_pago?: number;
  juros_pendente?: number;
  juros_pagamentos?: any[];
};

export type Client = {
  id: string;
  nome: string;
  cpf?: string;
  telefone?: string;
  created_at: string;
};

export type Operacao = {
  id: string;
  client_id?: string | null;
  client_name?: string;
  cheques: Cheque[];
  tipo_juros: "simples" | "composto";
  taxa: number;
  periodo_taxa: "mensal" | "diaria";
  data_operacao: string;
  despesa?: number;
  observacoes?: string;
  total_bruto: number;
  total_juros: number;
  total_liquido: number;
  dias_medio: number;
  created_at: string;
};

export type Emprestimo = {
  id: string;
  client_id?: string | null;
  client_name?: string;
  valor_principal: number;
  taxa: number;
  periodo_taxa: "mensal" | "diaria";
  tipo_juros: "simples" | "composto";
  data_emprestimo: string;
  prazo_dias: number;
  data_vencimento: string;
  juros_total: number;
  valor_total: number;
  despesa?: number;
  observacoes?: string;
  status: "aberto" | "quitado";
  data_quitacao?: string | null;
  created_at: string;
  juros_pago?: number;
  juros_pendente?: number;
  juros_pagamentos?: any[];
  amortizacoes?: any[];
};

export type Despesa = {
  id: string;
  descricao: string;
  valor: number;
  categoria?: string;
  tipo?: "fixa" | "variavel";
  data: string;
  vencimento?: string;
  pago: boolean;
  data_pagamento?: string | null;
  recorrente?: boolean;
  recorrencia?: "mensal" | "semanal" | "anual";
  observacoes?: string;
  created_at: string;
};

export type Nota = {
  id: string;
  titulo?: string;
  conteudo: string;
  cor?: string;
  fixada?: boolean;
  concluida?: boolean;
  created_at: string;
  updated_at?: string;
};

export type Movimento = {
  id: string;
  tipo: "aporte" | "retirada" | "despesa";
  valor: number;
  descricao?: string;
  data: string;
  vencimento?: string;
  pago?: boolean;
  categoria?: string;
  repete?: "fixo" | "parcelas" | null;
  qtd_parcelas?: number | null;
  parent_id?: string | null;
  parcela_num?: number | null;
  serie_id?: string | null;
  serie_tipo?: "fixo" | "parcelado" | null;
  created_at: string;
};

export type DashboardStats = {
  capital_emprestado: number;
  saldo_a_receber: number;
  juros_total: number;
  juros_a_receber: number;
  despesas_total: number;
  liquido_empresa: number;
  saldo_caixa: number;
  entradas_caixa: number;
  saidas_caixa: number;
  cheques_operado: number;
  cheques_juros: number;
  cheques_liquido: number;
  cheques_qtd: number;
  cheques_recebidos_face: number;
  cheques_recebidos_qtd: number;
  cheques_aberto_face: number;
  cheques_aberto_qtd: number;
  emprestimos_principal: number;
  emprestimos_juros: number;
  emprestimos_qtd: number;
  emprestimos_abertos: number;
  mes_volume: number;
  mes_juros: number;
  mes_operacoes: number;
  total_clientes: number;
  juros_total_consolidado: number;
  juros_recebido_consolidado: number;
  juros_a_receber_consolidado: number;
  valor_a_receber_bruto: number;
};

// =================================================================
//  Storage keys
// =================================================================
const K_CLIENTS = "jurosa.clients.v1";
const K_OPERATIONS = "jurosa.operations.v1";
const K_EMPRESTIMOS = "jurosa.emprestimos.v1";
const K_DESPESAS = "jurosa.despesas.v1";
const K_NOTAS = "jurosa.notas.v1";
const K_MOVIMENTOS = "jurosa.movimentos.v1";

// =================================================================
//  Helpers
// =================================================================
const todayISO = () => {
  // Local-day ISO (YYYY-MM-DD) in the device's timezone — avoid UTC drift.
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};
const nowISO = () => new Date().toISOString();

const uid = () =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

const parseDate = (s: string): Date => {
  // Accept "YYYY-MM-DD" or full ISO
  const d = s.length === 10 ? new Date(s + "T00:00:00") : new Date(s);
  return d;
};

const diffDays = (a: Date, b: Date): number => {
  const ms = b.getTime() - a.getTime();
  return Math.max(0, Math.round(ms / (1000 * 60 * 60 * 24)));
};

const round2 = (n: number) => Math.round(n * 100) / 100;

const pad2 = (n: number) => String(n).padStart(2, "0");
const toISODate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

// Novo vencimento ao renovar/pagar só juros:
//  - 30 dias = mesmo dia do mês seguinte (25/12/2026 → 25/01/2027);
//    se o mês não tiver o dia, usa o último dia (31/01 → 28/02).
//  - Outros prazos (ex.: 15 dias) somam os dias normalmente.
export const shiftVencimento = (iso: string, dias: number): string => {
  const base = parseDate(iso);
  if (Number(dias) === 30) {
    const y = base.getFullYear();
    const m = base.getMonth() + 1;
    const last = new Date(y, m + 1, 0).getDate();
    return toISODate(new Date(y, m, Math.min(base.getDate(), last)));
  }
  base.setDate(base.getDate() + Number(dias));
  return toISODate(base);
};

// Desfaz um deslocamento de vencimento registrado no histórico.
// Usa a diferença real (anterior → novo) quando disponível.
const unshiftVencimento = (atual: string, entry: any, diasFallback: number): string => {
  const d = parseDate(atual);
  let delta = Number(diasFallback) || 0;
  if (entry?.vencimento_anterior && entry?.vencimento_novo) {
    delta = Math.round(
      (parseDate(entry.vencimento_novo).getTime() - parseDate(entry.vencimento_anterior).getTime()) / 86400000,
    );
  }
  d.setDate(d.getDate() - delta);
  return toISODate(d);
};

// Juros "feitos" mês a mês (cheques + empréstimos):
//  - Cheque: juros da operação contam no mês em que foi feita.
//  - Empréstimo: juros contratados contam no mês em que foi feito; juros
//    recebidos em meses seguintes (renovação/rolagem paga/quitação) contam
//    no mês em que foram recebidos.
type JurosEvento = {
  mes: string;
  valor: number;
  tipo: "cheque" | "emprestimo";
  cliente: string;
  data: string;
  detalhe: string;
};
// Juros de atraso (mora) sobre um valor, pela mesma taxa da operação.
// Atraso de CHEQUE: mesma conta da mensagem — desde o vencimento, cada mês completo = 1 mês de
// juros e os dias que sobram = proporcional ao dia.
export const moraCheque = (ch: { valor?: number; vencimento?: string; recebido?: boolean }, op: { taxa: number; periodo_taxa: string }): number =>
  !ch.recebido && ch.vencimento && estaVencido(ch.vencimento)
    ? jurosAteHoje(ch.vencimento, jurosDoMes(ch.valor || 0, op.taxa, op.periodo_taxa)).total
    : 0;

// Juros de HOJE de um empréstimo aberto — mesma conta da tela e da mensagem:
// vencido → desde a data do empréstimo (ou do último mês renovado), mês completo + dias proporcionais,
// menos juros já pagos no período, mais renovações pendentes.
export const jurosHojeEmprestimo = (e: any): number => {
  const rolPaga = (e.juros_pagamentos || []).reduce(
    (a: number, p: any) => a + (p?.tipo === "rolagem" && p.pagar_agora ? Number(p.valor || 0) : 0),
    0,
  );
  const pago = Math.max(0, (e.juros_pago || 0) - rolPaga);
  const base = estaVencido(e.data_vencimento)
    ? jurosAteHoje(inicioEmprestimo(e), jurosDoMes(e.valor_principal || 0, e.taxa, e.periodo_taxa)).total
    : e.juros_total || 0;
  return round2(Math.max(0, base - pago) + (e.juros_pendente || 0));
};
export function moraSobre(
  valor: number,
  taxa: number,
  periodo: "mensal" | "diaria",
  tipo: "simples" | "composto",
  dias: number,
): number {
  if (!(dias > 0) || !(valor > 0)) return 0;
  const i = (taxa || 0) / 100;
  const t = periodo === "mensal" ? dias / 30 : dias;
  const m = tipo === "composto" ? valor * (Math.pow(1 + i, t) - 1) : valor * i * t;
  return round2(m);
}

// Resumo mês a mês: juros que entraram no caixa e despesas pagas.
//  - Cheque recebido: juros do cheque contam no mês do recebimento.
//  - Juros pagos (cheque ou empréstimo, inclusive renovação paga): mês do pagamento.
//  - Despesa paga: mês do pagamento (ou do vencimento, se não houver data).
type ResumoItem = { data: string; nome: string; detalhe: string; valor: number };
type ResumoMes = {
  mes: string;
  juros_recebidos: number;
  despesas: number;
  resultado: number;
  itens_juros: ResumoItem[];
  itens_despesas: ResumoItem[];
};
function resumoMensalCalc(
  ops: Operacao[],
  emprestimos: Emprestimo[],
  movimentos: Movimento[],
): ResumoMes[] {
  const map = new Map<string, ResumoMes>();
  const add = (
    iso: string | null | undefined,
    k: "juros_recebidos" | "despesas",
    v: number,
    nome: string,
    detalhe: string,
  ) => {
    const data = String(iso || "").slice(0, 10);
    const mes = data.slice(0, 7);
    if (mes.length < 7 || !(v > 0)) return;
    const row = map.get(mes) || {
      mes, juros_recebidos: 0, despesas: 0, resultado: 0, itens_juros: [], itens_despesas: [],
    };
    row[k] = round2(row[k] + v);
    row.resultado = round2(row.juros_recebidos - row.despesas);
    (k === "juros_recebidos" ? row.itens_juros : row.itens_despesas).push({ data, nome, detalhe, valor: round2(v) });
    map.set(mes, row);
  };
  const pagou = (p: any) => !(p?.tipo === "rolagem" && !p.pagar_agora);
  const tipoPg = (p: any) =>
    p?.tipo === "rolagem" ? "renovação" : p?.tipo === "quitacao" ? "quitação" : "juros pagos";
  for (const op of ops) {
    const nome = op.client_name || "Sem cliente";
    for (const ch of op.cheques as any[]) {
      const chq = `Cheque ${[ch.banco, ch.numero].filter(Boolean).join(" ")}`.trim();
      if (ch.recebido) add(ch.data_recebimento || ch.vencimento, "juros_recebidos", ch.juros || 0, nome, `${chq} · recebido`);
      for (const p of ch.juros_pagamentos || []) {
        if (pagou(p)) add(p.data, "juros_recebidos", Number(p.valor || 0), nome, `${chq} · ${tipoPg(p)}`);
      }
    }
  }
  for (const e of emprestimos) {
    const nome = e.client_name || "Sem cliente";
    for (const p of e.juros_pagamentos || []) {
      if (pagou(p)) add(p.data, "juros_recebidos", Number(p.valor || 0), nome, `Empréstimo · ${tipoPg(p)}`);
    }
  }
  for (const m of movimentos as any[]) {
    if (m.tipo === "despesa" && m.pago) {
      add(m.data_pagamento || m.vencimento || m.data, "despesas", m.valor || 0, m.descricao || "Despesa", m.categoria || "");
    }
  }
  for (const r of map.values()) {
    r.itens_juros.sort((a, b) => a.data.localeCompare(b.data));
    r.itens_despesas.sort((a, b) => a.data.localeCompare(b.data));
  }
  return Array.from(map.values()).sort((a, b) => b.mes.localeCompare(a.mes));
}

function jurosEventos(ops: Operacao[], emprestimos: Emprestimo[]): JurosEvento[] {
  const out: JurosEvento[] = [];
  for (const op of ops) {
    const data = (op.data_operacao || "").slice(0, 10);
    if (data.length < 7 || !(op.total_juros > 0)) continue;
    out.push({
      mes: data.slice(0, 7),
      valor: round2(op.total_juros),
      tipo: "cheque",
      cliente: op.client_name || "Sem cliente",
      data,
      detalhe: `${op.cheques.length} cheque(s)`,
    });
    for (const ch of op.cheques as any[]) {
      for (const p of ch.juros_pagamentos || []) {
        // Renovação (paga ou a pagar) = juros novos feitos no mês da renovação
        if (p?.tipo !== "rolagem") continue;
        const pd = String(p.data || "").slice(0, 10);
        const valor = Number(p.valor || 0);
        if (pd.length < 7 || !(valor > 0)) continue;
        out.push({
          mes: pd.slice(0, 7),
          valor: round2(valor),
          tipo: "cheque",
          cliente: op.client_name || "Sem cliente",
          data: pd,
          detalhe: `Cheque ${ch.numero || ""} · renovação ${p.dias || ""}d`.replace(/\s+/g, " ").trim(),
        });
      }
    }
  }
  for (const e of emprestimos) {
    const data = (e.data_emprestimo || "").slice(0, 10);
    if (data.length < 7) continue;
    const mesCriacao = data.slice(0, 7);
    const cliente = e.client_name || "Sem cliente";
    if (e.juros_total > 0) {
      out.push({
        mes: mesCriacao,
        valor: round2(e.juros_total),
        tipo: "emprestimo",
        cliente,
        data,
        detalhe: `Empréstimo · ${e.taxa}% ${e.periodo_taxa === "mensal" ? "a.m." : "a.d."}`,
      });
    }
    let jaPagoContratado = 0;
    const pgs = [...(e.juros_pagamentos || [])].sort((a: any, b: any) =>
      String(a?.data || "").localeCompare(String(b?.data || "")),
    );
    for (const p of pgs) {
      const pd = String(p?.data || "").slice(0, 10);
      if (pd.length < 7) continue;
      // Quitação: a parte que cobre renovação pendente já foi contada na própria renovação
      let valor = Number(p.valor || 0) - (p.tipo === "quitacao" ? Number(p.pendente || 0) : 0);
      if (!(valor > 0)) continue;
      if (p.tipo === "rolagem") {
        // Renovação (paga ou a pagar): juros novos, contam no mês da renovação.
      } else {
        // Pagamento de juros/quitação: o que cobre os juros contratados já
        // foi contado no mês do empréstimo; só o excedente é juros novo.
        const restante = Math.max(0, (e.juros_total || 0) - jaPagoContratado);
        const cobre = Math.min(restante, valor);
        jaPagoContratado += cobre;
        valor -= cobre;
        if (!(valor > 0.004)) continue;
      }
      out.push({
        mes: pd.slice(0, 7),
        valor: round2(valor),
        tipo: "emprestimo",
        cliente,
        data: pd,
        detalhe:
          p.tipo === "rolagem"
            ? `Empréstimo · renovação ${p.dias || ""}d`.trim()
            : p.tipo === "quitacao"
              ? "Empréstimo · quitação"
              : "Empréstimo · juros recebido",
      });
    }
  }
  return out;
}


// Keeps an Operacao's totals (total_bruto / total_juros / total_liquido /
// dias_medio) in sync after in-place edits to its cheques array.
function recomputeOperationTotals(op: Operacao): void {
  let total_bruto = 0;
  let total_juros = 0;
  let total_dias_valor = 0;
  for (const ch of op.cheques) {
    total_bruto += ch.valor || 0;
    total_juros += ch.juros || 0;
    total_dias_valor += (ch.valor || 0) * (ch.dias || 0);
  }
  op.total_bruto = round2(total_bruto);
  op.total_juros = round2(total_juros);
  op.total_liquido = round2(total_bruto - total_juros);
  op.dias_medio = total_bruto > 0 ? round2(total_dias_valor / total_bruto) : 0;
}

// Pure port of backend calcular_juros() — same math, same rounding.
export const calcularJuros = (
  valor: number,
  dias: number,
  taxa: number,
  tipo_juros: "simples" | "composto",
  periodo_taxa: "mensal" | "diaria",
): number => {
  if (dias < 0) dias = 0;
  const i = taxa / 100;
  let juros: number;
  if (periodo_taxa === "mensal") {
    juros =
      tipo_juros === "simples"
        ? valor * i * (dias / 30)
        : valor * (Math.pow(1 + i, dias / 30) - 1);
  } else {
    juros =
      tipo_juros === "simples"
        ? valor * i * dias
        : valor * (Math.pow(1 + i, dias) - 1);
  }
  return round2(juros);
};

// =================================================================
//  Low-level storage helpers (list of objects)
// =================================================================
async function getList<T>(key: string): Promise<T[]> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function setList<T>(key: string, items: T[]): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(items));
}

// =================================================================
//  Clients
// =================================================================
export const localdb = {
  // ---------------- Clients ----------------
  listClients: async (): Promise<Client[]> => {
    const list = await getList<Client>(K_CLIENTS);
    return list.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  },

  createClient: async (body: {
    nome: string;
    cpf?: string;
    telefone?: string;
  }): Promise<Client> => {
    const list = await getList<Client>(K_CLIENTS);
    const c: Client = {
      id: uid(),
      nome: body.nome.trim(),
      cpf: body.cpf,
      telefone: body.telefone,
      created_at: nowISO(),
    };
    list.push(c);
    await setList(K_CLIENTS, list);
    return c;
  },

  updateClient: async (
    id: string,
    body: { nome?: string; cpf?: string; telefone?: string },
  ): Promise<Client> => {
    const list = await getList<Client>(K_CLIENTS);
    const idx = list.findIndex((c) => c.id === id);
    if (idx === -1) throw new Error("Cliente não encontrado");
    const updated: Client = {
      ...list[idx],
      ...(body.nome !== undefined && body.nome.trim()
        ? { nome: body.nome.trim() }
        : {}),
      ...(body.cpf !== undefined ? { cpf: body.cpf } : {}),
      ...(body.telefone !== undefined ? { telefone: body.telefone } : {}),
    };
    list[idx] = updated;
    await setList(K_CLIENTS, list);
    // Propagate name change to existing operations
    if (body.nome !== undefined) {
      const ops = await getList<Operacao>(K_OPERATIONS);
      let changed = false;
      for (const op of ops) {
        if (op.client_id === id) {
          op.client_name = updated.nome;
          changed = true;
        }
      }
      if (changed) await setList(K_OPERATIONS, ops);
    }
    return updated;
  },

  deleteClient: async (id: string): Promise<{ ok: true }> => {
    const list = await getList<Client>(K_CLIENTS);
    await setList(K_CLIENTS, list.filter((c) => c.id !== id));
    return { ok: true };
  },

  // ---------------- Operations (Troca de Cheques) ----------------
  calc: async (body: {
    cheques: Cheque[];
    tipo_juros: "simples" | "composto";
    taxa: number;
    periodo_taxa: "mensal" | "diaria";
    data_operacao?: string;
  }) => {
    const base = parseDate(body.data_operacao || todayISO());
    const cheques_out: Cheque[] = [];
    let total_bruto = 0;
    let total_juros = 0;
    let total_dias_valor = 0;
    for (const ch of body.cheques) {
      const venc = parseDate(ch.vencimento);
      const dias = diffDays(base, venc);
      const juros = calcularJuros(
        ch.valor,
        dias,
        body.taxa,
        body.tipo_juros,
        body.periodo_taxa,
      );
      const liquido = round2(ch.valor - juros);
      cheques_out.push({ ...ch, dias, juros, liquido });
      total_bruto += ch.valor;
      total_juros += juros;
      total_dias_valor += ch.valor * dias;
    }
    const total_liquido = round2(total_bruto - total_juros);
    const dias_medio =
      total_bruto > 0 ? round2(total_dias_valor / total_bruto) : 0;
    return {
      cheques: cheques_out,
      total_bruto: round2(total_bruto),
      total_juros: round2(total_juros),
      total_liquido,
      dias_medio,
    };
  },

  listOperations: async (): Promise<Operacao[]> => {
    const list = await getList<Operacao>(K_OPERATIONS);
    return list.sort((a, b) =>
      (b.created_at || "").localeCompare(a.created_at || ""),
    );
  },

  getOperation: async (id: string): Promise<Operacao> => {
    const list = await getList<Operacao>(K_OPERATIONS);
    const op = list.find((o) => o.id === id);
    if (!op) throw new Error("Operação não encontrada");
    return op;
  },

  createOperation: async (body: {
    client_id?: string | null;
    client_name?: string;
    cheques: Cheque[];
    tipo_juros: "simples" | "composto";
    taxa: number;
    periodo_taxa: "mensal" | "diaria";
    data_operacao?: string;
    despesa?: number;
    observacoes?: string;
  }): Promise<Operacao> => {
    const calc = await localdb.calc(body);
    // If a client was linked by id, prefer the stored client name (canonical)
    // so the op stays in sync even if the user typed a nickname.
    let clientName = body.client_name || "";
    if (body.client_id) {
      const clients = await getList<Client>(K_CLIENTS);
      const cli = clients.find((c) => c.id === body.client_id);
      if (cli?.nome) clientName = cli.nome;
    }
    const op: Operacao = {
      id: uid(),
      client_id: body.client_id,
      client_name: clientName,
      cheques: calc.cheques.map((ch) => ({
        ...ch,
        recebido: false,
        juros_pago: 0,
        juros_pendente: 0,
        juros_pagamentos: [],
      })),
      tipo_juros: body.tipo_juros,
      taxa: body.taxa,
      periodo_taxa: body.periodo_taxa,
      data_operacao: body.data_operacao || todayISO(),
      despesa: round2(body.despesa || 0),
      observacoes: body.observacoes || "",
      total_bruto: calc.total_bruto,
      total_juros: calc.total_juros,
      total_liquido: calc.total_liquido,
      dias_medio: calc.dias_medio,
      created_at: nowISO(),
    };
    const list = await getList<Operacao>(K_OPERATIONS);
    list.push(op);
    await setList(K_OPERATIONS, list);
    return op;
  },

  updateOperation: async (
    id: string,
    body: {
      client_id?: string | null;
      client_name?: string;
      cheques: Cheque[];
      tipo_juros: "simples" | "composto";
      taxa: number;
      periodo_taxa: "mensal" | "diaria";
      data_operacao?: string;
      despesa?: number;
      observacoes?: string;
    },
  ): Promise<Operacao> => {
    const list = await getList<Operacao>(K_OPERATIONS);
    const idx = list.findIndex((o) => o.id === id);
    if (idx === -1) throw new Error("Operação não encontrada");
    const current = list[idx];

    // Preserve full per-cheque state by matching (numero|banco|valor):
    // recebido, data_recebimento, juros_pago, juros_pendente, juros_pagamentos
    // e amortizacoes continuam depois de uma edição da operação.
    const receivedState = new Map<string, any>();
    for (const old of current.cheques as any[]) {
      const k = `${old.numero || ""}|${old.banco || ""}|${old.valor}`;
      receivedState.set(k, {
        recebido: !!old.recebido,
        data_recebimento: old.data_recebimento,
        juros_pago: old.juros_pago || 0,
        juros_pendente: old.juros_pendente || 0,
        juros_pagamentos: old.juros_pagamentos || [],
        amortizacoes: old.amortizacoes || [],
      });
    }

    const calc = await localdb.calc(body);
    const newCheques: Cheque[] = calc.cheques.map((ch) => {
      const k = `${ch.numero || ""}|${ch.banco || ""}|${ch.valor}`;
      const preserved = receivedState.get(k) || {};
      return {
        ...ch,
        recebido: !!preserved.recebido,
        data_recebimento: preserved.data_recebimento || null,
        juros_pago: preserved.juros_pago || 0,
        juros_pendente: (preserved as any).juros_pendente || 0,
        juros_pagamentos: (preserved as any).juros_pagamentos || [],
        // @ts-expect-error amortizacoes is a dynamic field on cheque
        amortizacoes: (preserved as any).amortizacoes || [],
      };
    });

    const updated: Operacao = {
      ...current,
      client_id: body.client_id ?? current.client_id,
      client_name: body.client_name ?? current.client_name,
      cheques: newCheques,
      tipo_juros: body.tipo_juros,
      taxa: body.taxa,
      periodo_taxa: body.periodo_taxa,
      data_operacao: body.data_operacao || current.data_operacao,
      despesa: round2(body.despesa || 0),
      observacoes: body.observacoes ?? current.observacoes,
      total_bruto: calc.total_bruto,
      total_juros: calc.total_juros,
      total_liquido: calc.total_liquido,
      dias_medio: calc.dias_medio,
    };
    list[idx] = updated;
    await setList(K_OPERATIONS, list);
    return updated;
  },

  deleteOperation: async (id: string): Promise<{ ok: true }> => {
    const list = await getList<Operacao>(K_OPERATIONS);
    await setList(K_OPERATIONS, list.filter((o) => o.id !== id));
    return { ok: true };
  },

  // ---------------- Receber / devolver / payments ----------------
  receberCheque: async (opId: string, idx: number): Promise<Operacao> => {
    const list = await getList<Operacao>(K_OPERATIONS);
    const pos = list.findIndex((o) => o.id === opId);
    if (pos === -1) throw new Error("Operação não encontrada");
    const op = list[pos];
    const ch = op.cheques[idx];
    if (!ch) throw new Error("Cheque não encontrado");
    ch.recebido = true;
    ch.data_recebimento = todayISO();
    list[pos] = op;
    await setList(K_OPERATIONS, list);
    return op;
  },

  devolverCheque: async (opId: string, idx: number): Promise<Operacao> => {
    const list = await getList<Operacao>(K_OPERATIONS);
    const pos = list.findIndex((o) => o.id === opId);
    if (pos === -1) throw new Error("Operação não encontrada");
    const op = list[pos];
    const ch = op.cheques[idx];
    if (!ch) throw new Error("Cheque não encontrado");
    ch.recebido = false;
    ch.data_recebimento = null;
    list[pos] = op;
    await setList(K_OPERATIONS, list);
    return op;
  },

  // Amortização de capital: diminui o valor devido do cheque sem mexer nos
  // totais originais da operação (op.total_bruto/juros/liquido continuam
  // iguais, pois representam o que foi operado originalmente).
  amortizarCheque: async (
    opId: string,
    idx: number,
    valor: number,
  ): Promise<Operacao> => {
    if (!valor || valor <= 0) throw new Error("Valor inválido");
    const list = await getList<Operacao>(K_OPERATIONS);
    const pos = list.findIndex((o) => o.id === opId);
    if (pos === -1) throw new Error("Operação não encontrada");
    const op = list[pos];
    const ch: any = op.cheques[idx];
    if (!ch) throw new Error("Cheque não encontrado");
    const amort = Math.min(valor, ch.valor);
    ch.valor = round2(ch.valor - amort);
    ch.amortizacoes = ch.amortizacoes || [];
    ch.amortizacoes.push({ valor: amort, data: todayISO() });
    if (ch.valor <= 0.001) {
      ch.recebido = true;
      ch.data_recebimento = todayISO();
    }
    list[pos] = op;
    await setList(K_OPERATIONS, list);
    return op;
  },

  deleteAmortizacaoCheque: async (
    opId: string,
    idx: number,
    aidx: number,
  ): Promise<Operacao> => {
    const list = await getList<Operacao>(K_OPERATIONS);
    const pos = list.findIndex((o) => o.id === opId);
    if (pos === -1) throw new Error("Operação não encontrada");
    const op = list[pos];
    const ch: any = op.cheques[idx];
    if (!ch) throw new Error("Cheque não encontrado");
    const arr = ch.amortizacoes || [];
    if (!arr[aidx]) throw new Error("Amortização não encontrada");
    const removed = arr.splice(aidx, 1)[0];
    ch.valor = round2(ch.valor + (removed?.valor || 0));
    ch.amortizacoes = arr;
    if (ch.valor > 0.001) {
      ch.recebido = false;
      ch.data_recebimento = null;
    }
    list[pos] = op;
    await setList(K_OPERATIONS, list);
    return op;
  },

  // Receber juros parcial (registra pagamento sem alterar o cheque principal)
  receberJurosCheque: async (
    opId: string,
    idx: number,
    valor?: number,
  ): Promise<Operacao> => {
    const list = await getList<Operacao>(K_OPERATIONS);
    const pos = list.findIndex((o) => o.id === opId);
    if (pos === -1) throw new Error("Operação não encontrada");
    const op = list[pos];
    const ch: any = op.cheques[idx];
    if (!ch) throw new Error("Cheque não encontrado");
    const pago = valor !== undefined && valor > 0 ? valor : (ch.juros || 0) - (ch.juros_pago || 0);
    if (pago <= 0) throw new Error("Nada a receber");
    ch.juros_pago = round2((ch.juros_pago || 0) + pago);
    ch.juros_pagamentos = ch.juros_pagamentos || [];
    ch.juros_pagamentos.push({ valor: pago, data: todayISO(), tipo: "juros" });
    list[pos] = op;
    await setList(K_OPERATIONS, list);
    return op;
  },

  deletePagamentoCheque: async (
    opId: string,
    idx: number,
    pidx: number,
  ): Promise<Operacao> => {
    const list = await getList<Operacao>(K_OPERATIONS);
    const pos = list.findIndex((o) => o.id === opId);
    if (pos === -1) throw new Error("Operação não encontrada");
    const op = list[pos];
    const ch: any = op.cheques[idx];
    if (!ch) throw new Error("Cheque não encontrado");
    const arr = ch.juros_pagamentos || [];
    if (!arr[pidx]) throw new Error("Pagamento não encontrado");
    const removed = arr.splice(pidx, 1)[0];
    const val = Number(removed?.valor || 0);

    if (removed?.tipo === "rolagem") {
      // Rolagem: desfaz apenas a quantidade de dias dessa entrada específica
      // (importante quando há várias rolagens empilhadas).
      if (removed.dias || removed.vencimento_novo) {
        ch.vencimento = unshiftVencimento(ch.vencimento, removed, Number(removed.dias));
      } else if (removed.vencimento_anterior) {
        // Fallback: se por algum motivo não tiver `dias`, volta pro anterior.
        ch.vencimento = removed.vencimento_anterior;
      }
      if (removed.pagar_agora) {
        ch.juros_pago = round2(Math.max(0, (ch.juros_pago || 0) - val));
      } else {
        ch.juros_pendente = round2(Math.max(0, (ch.juros_pendente || 0) - val));
      }
    } else {
      // Pagamento parcial de juros normal — só desconta do pago.
      ch.juros_pago = round2(Math.max(0, (ch.juros_pago || 0) - val));
    }

    ch.juros_pagamentos = arr;
    list[pos] = op;
    await setList(K_OPERATIONS, list);
    return op;
  },

  // Prorrogar vencimento (adiciona dias e recalcula juros do período extra).
  // Os juros do período extra entram em `juros_pendente` (não em ch.juros) e
  // o histórico guarda `{tipo:'rolagem', pagar_agora, dias, data, valor,
  // vencimento_anterior, vencimento_novo}` para a tela de detalhe mostrar
  // corretamente e permitir desfazer.
  prorrogarCheque: async (
    opId: string,
    idx: number,
    dias: 15 | 30,
    pagarAgora: boolean,
  ): Promise<Operacao> => {
    const list = await getList<Operacao>(K_OPERATIONS);
    const pos = list.findIndex((o) => o.id === opId);
    if (pos === -1) throw new Error("Operação não encontrada");
    const op = list[pos];
    const ch: any = op.cheques[idx];
    if (!ch) throw new Error("Cheque não encontrado");

    // Juros do período extra sobre o valor atual do cheque
    const jurosExtra = calcularJuros(
      ch.valor,
      dias,
      op.taxa,
      op.tipo_juros,
      op.periodo_taxa,
    );

    const vencAnterior = ch.vencimento;
    ch.vencimento = shiftVencimento(ch.vencimento, dias);

    ch.juros_pagamentos = ch.juros_pagamentos || [];

    if (pagarAgora) {
      ch.juros_pago = round2((ch.juros_pago || 0) + jurosExtra);
      ch.juros_pagamentos.push({
        tipo: "rolagem",
        pagar_agora: true,
        dias,
        valor: jurosExtra,
        data: todayISO(),
        vencimento_anterior: vencAnterior,
        vencimento_novo: ch.vencimento,
      });
    } else {
      // juros do período extra fica pendente — não altera ch.juros nem totais
      ch.juros_pendente = round2((ch.juros_pendente || 0) + jurosExtra);
      ch.juros_pagamentos.push({
        tipo: "rolagem",
        pagar_agora: false,
        dias,
        valor: jurosExtra,
        data: todayISO(),
        vencimento_anterior: vencAnterior,
        vencimento_novo: ch.vencimento,
      });
    }

    list[pos] = op;
    await setList(K_OPERATIONS, list);
    return op;
  },

  quitarChequeAntecipado: async (
    opId: string,
    idx: number,
  ): Promise<Operacao> => {
    const list = await getList<Operacao>(K_OPERATIONS);
    const pos = list.findIndex((o) => o.id === opId);
    if (pos === -1) throw new Error("Operação não encontrada");
    const op = list[pos];
    const ch: any = op.cheques[idx];
    if (!ch) throw new Error("Cheque não encontrado");
    ch.recebido = true;
    ch.data_recebimento = todayISO();
    ch.antecipado = true;
    list[pos] = op;
    await setList(K_OPERATIONS, list);
    return op;
  },

  // ---------------- Dashboard ----------------
  dashboard: async (): Promise<DashboardStats> => {
    const [ops, clients, emprestimos, despesas, movimentos] = await Promise.all([
      getList<Operacao>(K_OPERATIONS),
      getList<Client>(K_CLIENTS),
      getList<Emprestimo>(K_EMPRESTIMOS),
      getList<Despesa>(K_DESPESAS),
      getList<Movimento>(K_MOVIMENTOS),
    ]);

    let cheques_operado = 0;
    let cheques_juros = 0;
    let cheques_liquido = 0;
    let cheques_qtd = 0;
    let cheques_recebidos_face = 0;
    let cheques_recebidos_qtd = 0;
    let cheques_aberto_face = 0;
    let cheques_aberto_qtd = 0;
    let cheques_juros_pago = 0;
    let cheques_juros_recebidos = 0;
    let cheques_amortizado = 0;
    let cheques_rolagem_juros = 0;
    let cheques_liquido_aberto = 0;
    let cheques_juros_pendente = 0;
    let despesas_total = 0;

    const now = new Date();
    const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
    let mes_volume = 0;
    let mes_juros = 0;
    let mes_operacoes = 0;

    for (const op of ops) {
      cheques_operado += op.total_bruto;
      cheques_juros += op.total_juros;
      cheques_liquido += op.total_liquido;
      cheques_qtd += op.cheques.length;
      despesas_total += op.despesa || 0;
      if ((op.data_operacao || "") >= monthStart) {
        mes_volume += op.total_bruto;
        mes_operacoes += 1;
      }
      for (const ch of op.cheques) {
        const c: any = ch;
        // Juros pagos em dinheiro pelo cliente (receber juros / renovação paga)
        cheques_juros_pago += c.juros_pago || 0;
        // Amortizações: dinheiro que o cliente já devolveu
        for (const a of c.amortizacoes || []) cheques_amortizado += Number(a?.valor || 0);
        // Juros de renovações (pagas ou pendentes) entram no total de juros
        for (const p of c.juros_pagamentos || []) {
          if (p?.tipo === "rolagem") cheques_rolagem_juros += Number(p.valor || 0);
        }
        if (ch.recebido) {
          cheques_juros_recebidos += ch.juros || 0;
          cheques_recebidos_face += ch.valor;
          cheques_recebidos_qtd += 1;
        } else {
          cheques_aberto_face += ch.valor;
          cheques_aberto_qtd += 1;
          cheques_liquido_aberto += Math.max(0, ch.valor - (ch.juros || 0));
          cheques_juros_pendente += c.juros_pendente || 0;
        }
      }
    }

    let emprestimos_principal = 0;
    let emprestimos_juros = 0;
    let emprestimos_qtd = emprestimos.length;
    let emprestimos_abertos = 0;
    let emp_juros_recebido = 0;
    let emp_juros_a_receber = 0;
    let emp_juros_pendente_atraso = 0;
    let emp_capital_aberto = 0;
    let emp_rolagem_juros = 0;
    // Juros recebidos além do contratado (atraso pago na quitação ou em pagamentos)
    let emp_juros_extra = 0;
    for (const e of emprestimos) {
      emprestimos_principal += e.valor_principal;
      emprestimos_juros += e.juros_total;
      emp_juros_recebido += e.juros_pago || 0;
      emp_juros_pendente_atraso += e.juros_pendente || 0;
      let rolagemPaga = 0;
      let pendQuitado = 0;
      for (const p of (e.juros_pagamentos || []) as any[]) {
        if (p?.tipo === "quitacao") pendQuitado += Number(p.pendente || 0);
        if (p?.tipo === "rolagem") {
          emp_rolagem_juros += Number(p.valor || 0);
          if (p.pagar_agora) rolagemPaga += Number(p.valor || 0);
        }
      }
      emp_juros_extra += Math.max(0, (e.juros_pago || 0) - rolagemPaga - pendQuitado - (e.juros_total || 0));
      if (e.status === "aberto") {
        emprestimos_abertos += 1;
        emp_capital_aberto += e.valor_principal;
        // Juros contratados ainda não pagos + juros de renovação pendentes
        emp_juros_a_receber +=
          Math.max(0, (e.juros_total || 0) - ((e.juros_pago || 0) - rolagemPaga)) +
          (e.juros_pendente || 0);
      }
      despesas_total += e.despesa || 0;
      if ((e.data_emprestimo || "") >= monthStart) {
        mes_volume += e.valor_principal;
        mes_operacoes += 1;
      }
    }
    const mesAtual = monthStart.slice(0, 7);
    for (const ev of jurosEventos(ops, emprestimos)) {
      if (ev.mes === mesAtual) mes_juros += ev.valor;
    }

    // Despesas standalone (legacy — a maioria agora vem via Movimentos).
    for (const d of despesas) {
      if (d.pago) despesas_total += d.valor || 0;
    }

    // Movimentos de caixa
    let entradas_caixa = 0;
    let saidas_caixa = 0;
    let mov_aporte = 0;
    let mov_retirada = 0;
    let mov_despesa_pagas = 0;
    let mov_despesa_a_pagar = 0;
    for (const m of movimentos) {
      if (m.tipo === "aporte") {
        entradas_caixa += m.valor;
        mov_aporte += m.valor;
      } else if (m.tipo === "retirada") {
        saidas_caixa += m.valor;
        mov_retirada += m.valor;
      } else if (m.tipo === "despesa") {
        if (m.pago) {
          saidas_caixa += m.valor;
          mov_despesa_pagas += m.valor;
          despesas_total += m.valor;
        } else {
          mov_despesa_a_pagar += m.valor || 0;
        }
      }
    }

    // Capital investido na rua: líquido de cheques (o que foi pago ao cliente)
    // + principal de empréstimos abertos.
    const capital_na_rua_liquido = cheques_liquido + emp_capital_aberto;

    // Saldo disponível em caixa:
    //   entradas_caixa (aportes + cheques recebidos)
    // + juros pagos em dinheiro (cheques e empréstimos)
    // − saídas_caixa  (retiradas + despesas pagas)
    // − capital_na_rua_liquido (dinheiro que está com o cliente)
    const saldo_disponivel =
      entradas_caixa +
      cheques_recebidos_face +
      cheques_juros_pago +
      cheques_amortizado +
      emp_juros_recebido -
      saidas_caixa -
      capital_na_rua_liquido;

    const saldo_a_receber = cheques_aberto_face;
    const juros_a_receber = round2(
      ops.reduce((acc, op) => {
        let s = 0;
        for (const ch of op.cheques)
          if (!ch.recebido) s += ch.juros || 0;
        return acc + s;
      }, 0) + cheques_juros_pendente,
    );

    // Valor bruto a receber = capital aberto + juros a receber
    // (valor de face do cheque já inclui os juros — não somar de novo;
    //  emp_juros_a_receber já inclui juros pendentes de renovação)
    const valor_a_receber_bruto =
      saldo_a_receber +
      cheques_juros_pendente +
      emp_capital_aberto +
      emp_juros_a_receber;
    const juros_total_geral =
      cheques_juros + cheques_rolagem_juros + emprestimos_juros + emp_rolagem_juros + emp_juros_extra;

    const stats: DashboardStats = {
      capital_emprestado: round2(cheques_liquido + emprestimos_principal),
      saldo_a_receber: round2(saldo_a_receber + emp_capital_aberto),
      juros_total: round2(juros_total_geral),
      juros_a_receber: round2(juros_a_receber + emp_juros_a_receber),
      despesas_total: round2(despesas_total),
      liquido_empresa: round2(
        cheques_juros + emp_juros_recebido - despesas_total,
      ),
      saldo_caixa: round2(saldo_disponivel),
      entradas_caixa: round2(entradas_caixa),
      saidas_caixa: round2(saidas_caixa),
      cheques_operado: round2(cheques_operado),
      cheques_juros: round2(cheques_juros),
      cheques_liquido: round2(cheques_liquido),
      cheques_qtd,
      cheques_recebidos_face: round2(cheques_recebidos_face),
      cheques_recebidos_qtd,
      cheques_aberto_face: round2(cheques_aberto_face),
      cheques_aberto_qtd,
      emprestimos_principal: round2(emprestimos_principal),
      emprestimos_juros: round2(emprestimos_juros),
      emprestimos_qtd,
      emprestimos_abertos,
      mes_volume: round2(mes_volume),
      mes_juros: round2(mes_juros),
      mes_operacoes,
      total_clientes: clients.length,
      juros_total_consolidado: round2(juros_total_geral),
      juros_recebido_consolidado: round2(
        emp_juros_recebido + cheques_juros_recebidos + cheques_juros_pago,
      ),
      juros_a_receber_consolidado: round2(
        juros_a_receber + emp_juros_a_receber,
      ),
      valor_a_receber_bruto: round2(valor_a_receber_bruto),
    };
    // Aliases used by legacy screens (same numbers under different names)
    (stats as any).saldo_disponivel = round2(saldo_disponivel);
    (stats as any).cheques_aberto_qtd = cheques_aberto_qtd;
    (stats as any).valor_emprestado_bruto = round2(cheques_liquido_aberto + emp_capital_aberto);
    (stats as any).capital_na_rua = round2(cheques_liquido_aberto + emp_capital_aberto);
    (stats as any).mov_aporte = round2(mov_aporte);
    (stats as any).mov_retirada = round2(mov_retirada);
    (stats as any).mov_despesa = round2(mov_despesa_pagas);
    (stats as any).mov_despesa_a_pagar = round2(mov_despesa_a_pagar);
    const esteMes = resumoMensalCalc(ops, emprestimos, movimentos).find((r) => r.mes === mesAtual);
    (stats as any).mes_juros_recebidos = esteMes?.juros_recebidos ?? 0;
    (stats as any).mes_despesas = esteMes?.despesas ?? 0;
    (stats as any).mes_resultado = esteMes?.resultado ?? 0;
    (stats as any).juros_atraso_pendente = round2(emp_juros_pendente_atraso);
    return stats;
  },

  // ---------------- Reports (Histórico, Devedores, Pagas) ----------------
  dividas: async () => {
    const [ops, clients, emprestimos] = await Promise.all([
      getList<Operacao>(K_OPERATIONS),
      getList<Client>(K_CLIENTS),
      getList<Emprestimo>(K_EMPRESTIMOS),
    ]);
    const clientById = new Map(clients.map((c) => [c.id, c]));
    const today = todayISO();
    const items: any[] = [];
    let total_aberto = 0;

    for (const op of ops) {
      for (let idx = 0; idx < op.cheques.length; idx++) {
        const ch: any = op.cheques[idx];
        if (ch.recebido) continue;
        const venc = ch.vencimento || op.data_operacao;
        const vd = parseDate(venc).getTime();
        const td = parseDate(today).getTime();
        const dias_para_vencer = Math.round((vd - td) / 86400000);
        const vencido = dias_para_vencer < 0;
        const client = op.client_id ? clientById.get(op.client_id) : undefined;
        const moraCh = moraCheque(ch, op);
        const pendCh = ch.juros_pendente || 0;
        items.push({
          type: "cheque",
          juros_hoje: round2((ch.juros || 0) + pendCh + moraCh),
          valor_hoje: round2((ch.valor || 0) + pendCh + moraCh),
          id: ch.numero || `${op.id}-${idx}`,
          op_id: op.id,
          idx,
          client_id: op.client_id || null,
          client_name: op.client_name || client?.nome || "Sem cliente",
          telefone: client?.telefone || "",
          valor: ch.valor,
          juros: ch.juros || 0,
          juros_pago: ch.juros_pago || 0,
          vencimento: venc,
          dias_para_vencer,
          vencido,
          label: ch.banco ? `${ch.banco} ${ch.numero || ""}`.trim() : `Cheque ${idx + 1}`,
          observacao: ch.observacao || "",
        });
        total_aberto += ch.valor;
      }
    }

    for (const e of emprestimos) {
      if (e.status !== "aberto") continue;
      const venc = e.data_vencimento;
      const vd = parseDate(venc).getTime();
      const td = parseDate(today).getTime();
      const dias_para_vencer = Math.round((vd - td) / 86400000);
      const vencido = dias_para_vencer < 0;
      const client = e.client_id ? clientById.get(e.client_id) : undefined;
      const jHoje = jurosHojeEmprestimo(e);
      items.push({
        type: "emprestimo",
        juros_hoje: round2(jHoje),
        valor_hoje: round2((e.valor_principal || 0) + jHoje),
        id: e.id,
        emp_id: e.id,
        client_id: e.client_id || null,
        client_name: e.client_name || client?.nome || "Sem cliente",
        telefone: client?.telefone || "",
        valor: e.valor_principal,
        juros: e.juros_total || 0,
        juros_pago: e.juros_pago || 0,
        vencimento: venc,
        dias_para_vencer,
        vencido,
        label: "Empréstimo",
        observacao: e.observacoes || "",
      });
      total_aberto += e.valor_principal;
    }

    items.sort(
      (a, b) =>
        parseDate(a.vencimento).getTime() - parseDate(b.vencimento).getTime(),
    );
    return {
      total_aberto: round2(total_aberto),
      total_vencido: round2(
        items.reduce((a, it) => a + (it.vencido ? it.valor_hoje ?? it.valor ?? 0 : 0), 0),
      ),
      total_hoje: round2(items.reduce((a, it) => a + (it.valor_hoje || 0), 0)),
      qtd: items.length,
      items,
    };
  },

  dividasPagas: async () => {
    const [ops, clients, emprestimos] = await Promise.all([
      getList<Operacao>(K_OPERATIONS),
      getList<Client>(K_CLIENTS),
      getList<Emprestimo>(K_EMPRESTIMOS),
    ]);
    const clientById = new Map(clients.map((c) => [c.id, c]));
    const items: any[] = [];
    let total = 0;
    for (const op of ops) {
      for (let idx = 0; idx < op.cheques.length; idx++) {
        const ch: any = op.cheques[idx];
        if (!ch.recebido) continue;
        const client = op.client_id ? clientById.get(op.client_id) : undefined;
        items.push({
          type: "cheque",
          id: ch.numero || `${op.id}-${idx}`,
          op_id: op.id,
          idx,
          client_id: op.client_id || null,
          client_name: op.client_name || client?.nome || "Sem cliente",
          valor: ch.valor,
          juros: ch.juros || 0,
          juros_pago: ch.juros_pago || 0,
          liquido: (ch.valor || 0) - (ch.juros || 0),
          data: ch.data_recebimento || op.data_operacao,
          data_operacao: op.data_operacao,
          data_recebimento: ch.data_recebimento || null,
          vencimento: ch.vencimento,
          dias_usados: ch.dias || 0,
          label: ch.banco ? `${ch.banco} ${ch.numero || ""}`.trim() : `Cheque ${idx + 1}`,
          banco: ch.banco || "",
          observacao: ch.observacao || "",
          antecipado: !!ch.antecipado,
          juros_pagamentos: ch.juros_pagamentos || [],
        });
        total += ch.valor;
      }
    }
    for (const e of emprestimos) {
      if (e.status !== "quitado") continue;
      const client = e.client_id ? clientById.get(e.client_id) : undefined;
      items.push({
        type: "emprestimo",
        id: e.id,
        emp_id: e.id,
        client_id: e.client_id || null,
        client_name: e.client_name || client?.nome || "Sem cliente",
        valor: e.valor_principal,
        juros: e.juros_total || 0,
        juros_pago: e.juros_pago || 0,
        data: e.data_quitacao || e.data_emprestimo,
        data_quitacao: e.data_quitacao || null,
        data_emprestimo: e.data_emprestimo,
        vencimento: e.data_vencimento,
        prazo_dias: e.prazo_dias,
        label: "Empréstimo",
        observacao: e.observacoes || "",
        juros_pagamentos: e.juros_pagamentos || [],
      });
      total += e.valor_principal;
    }
    items.sort((a, b) => (b.data || "").localeCompare(a.data || ""));
    return { total: round2(total), qtd: items.length, items };
  },

  resumoMensal: async () => {
    const [ops, emprestimos, movimentos] = await Promise.all([
      getList<Operacao>(K_OPERATIONS),
      getList<Emprestimo>(K_EMPRESTIMOS),
      getList<Movimento>(K_MOVIMENTOS),
    ]);
    const meses = resumoMensalCalc(ops, emprestimos, movimentos);
    const sum = (k: "juros_recebidos" | "despesas") => round2(meses.reduce((a, m) => a + m[k], 0));
    const juros = sum("juros_recebidos");
    const despesas = sum("despesas");
    return { meses, total_juros: juros, total_despesas: despesas, total_resultado: round2(juros - despesas) };
  },

  // Histórico completo de um cliente: todos os cheques e empréstimos, com
  // total devido (o que ainda falta receber) e juros já pagos.
  clienteHistorico: async (clientId: string) => {
    const [ops, clients, emprestimos] = await Promise.all([
      getList<Operacao>(K_OPERATIONS),
      getList<Client>(K_CLIENTS),
      getList<Emprestimo>(K_EMPRESTIMOS),
    ]);
    const client = clients.find((c) => c.id === clientId) || null;
    const nome = (client?.nome || "").trim().toLowerCase();
    const isDele = (cid?: string | null, cname?: string) =>
      cid ? cid === clientId : !!nome && (cname || "").trim().toLowerCase() === nome;
    const today = parseDate(todayISO()).getTime();
    const diasPara = (iso: string) =>
      Math.round((parseDate(iso).getTime() - today) / 86400000);

    let devido = 0;
    let juros_pagos = 0;
    let juros_a_receber = 0;
    let juros_atraso = 0;

    const cheques: any[] = [];
    for (const op of ops) {
      if (!isDele(op.client_id, op.client_name)) continue;
      op.cheques.forEach((ch: any, idx: number) => {
        const venc = ch.vencimento || op.data_operacao;
        const jp = (ch.recebido ? ch.juros || 0 : 0) + (ch.juros_pago || 0);
        const atraso = ch.recebido ? 0 : Math.max(0, -diasPara(venc));
        const mora = moraCheque(ch, op);
        juros_pagos += jp;
        if (!ch.recebido) {
          devido += (ch.valor || 0) + (ch.juros_pendente || 0) + mora;
          juros_a_receber += (ch.juros || 0) + (ch.juros_pendente || 0);
          juros_atraso += mora;
        }
        cheques.push({
          op_id: op.id,
          idx,
          label: ch.banco ? `${ch.banco} ${ch.numero || ""}`.trim() : `Cheque ${ch.numero || idx + 1}`,
          valor: ch.valor || 0,
          juros: ch.juros || 0,
          juros_pago: round2(jp),
          dias_atraso: atraso,
          mora,
          devido: ch.recebido ? 0 : round2((ch.valor || 0) + (ch.juros_pendente || 0) + mora),
          data_operacao: op.data_operacao,
          vencimento: venc,
          recebido: !!ch.recebido,
          data_recebimento: ch.data_recebimento || null,
          vencido: !ch.recebido && diasPara(venc) < 0,
        });
      });
    }

    const emps: any[] = [];
    for (const e of emprestimos) {
      if (!isDele(e.client_id, e.client_name)) continue;
      const jp = e.juros_pago || 0;
      const aberto = e.status === "aberto";
      const atraso = aberto ? Math.max(0, -diasPara(e.data_vencimento)) : 0;
      const rolagemPaga = (e.juros_pagamentos || []).reduce(
        (a: number, p: any) => a + (p?.tipo === "rolagem" && p.pagar_agora ? Number(p.valor || 0) : 0),
        0,
      );
      const jr = aberto
        ? Math.max(0, (e.juros_total || 0) - (jp - rolagemPaga)) + (e.juros_pendente || 0)
        : 0;
      // Atraso = diferença entre os juros de hoje (mesma conta da tela/mensagem) e o contratado
      const mora = aberto ? round2(Math.max(0, jurosHojeEmprestimo(e) - jr)) : 0;
      juros_pagos += jp;
      if (aberto) {
        devido += (e.valor_principal || 0) + jr + mora;
        juros_a_receber += jr;
        juros_atraso += mora;
      }
      emps.push({
        emp_id: e.id,
        valor_principal: e.valor_principal || 0,
        juros_total: e.juros_total || 0,
        juros_pago: round2(jp),
        juros_a_receber: round2(jr),
        dias_atraso: atraso,
        mora,
        devido: aberto ? round2((e.valor_principal || 0) + jr + mora) : 0,
        taxa: e.taxa,
        periodo_taxa: e.periodo_taxa,
        data_emprestimo: e.data_emprestimo,
        vencimento: e.data_vencimento,
        status: e.status,
        data_quitacao: e.data_quitacao || null,
        vencido: e.status === "aberto" && diasPara(e.data_vencimento) < 0,
      });
    }

    // Abertos primeiro (por vencimento), depois quitados/recebidos (mais recentes).
    const ord = (a: any, b: any, aberto: (x: any) => boolean) => {
      const oa = aberto(a), ob = aberto(b);
      if (oa !== ob) return oa ? -1 : 1;
      return oa
        ? (a.vencimento || "").localeCompare(b.vencimento || "")
        : (b.vencimento || "").localeCompare(a.vencimento || "");
    };
    cheques.sort((a, b) => ord(a, b, (x) => !x.recebido));
    emps.sort((a, b) => ord(a, b, (x) => x.status === "aberto"));

    return {
      client,
      resumo: {
        total_devido: round2(devido),
        juros_pagos: round2(juros_pagos),
        juros_a_receber: round2(juros_a_receber),
        juros_atraso: round2(juros_atraso),
        cheques_qtd: cheques.length,
        cheques_abertos: cheques.filter((c) => !c.recebido).length,
        emp_qtd: emps.length,
        emp_abertos: emps.filter((e) => e.status === "aberto").length,
      },
      cheques,
      emprestimos: emps,
    };
  },

  devedores: async () => {
    // Valores de HOJE (capital + juros + juros de atraso), igual ao Histórico
    const { items: dividas } = await localdb.dividas();
    const map = new Map<
      string,
      {
        client_id: string | null;
        client_name: string;
        telefone: string;
        cheques_qtd: number;
        cheques_valor: number;
        emp_qtd: number;
        emp_valor: number;
        total: number;
      }
    >();
    for (const d of dividas) {
      const cid = d.client_id || "__anon__";
      const row =
        map.get(cid) ||
        {
          client_id: d.client_id || null,
          client_name: d.client_name,
          telefone: d.telefone || "",
          cheques_qtd: 0,
          cheques_valor: 0,
          emp_qtd: 0,
          emp_valor: 0,
          total: 0,
        };
      const v = d.valor_hoje ?? d.valor ?? 0;
      if (d.type === "cheque") {
        row.cheques_qtd += 1;
        row.cheques_valor = round2(row.cheques_valor + v);
      } else {
        row.emp_qtd += 1;
        row.emp_valor = round2(row.emp_valor + v);
      }
      row.total = round2(row.cheques_valor + row.emp_valor);
      map.set(cid, row);
    }
    const items = Array.from(map.values()).sort((a, b) => b.total - a.total);
    const total_devedores = items.reduce((acc, it) => acc + it.total, 0);
    return {
      total_devedores: round2(total_devedores),
      qtd_clientes: items.length,
      items,
    };
  },

  jurosPorMes: async () => {
    const [ops, emprestimos] = await Promise.all([
      getList<Operacao>(K_OPERATIONS),
      getList<Emprestimo>(K_EMPRESTIMOS),
    ]);
    const byMonth = new Map<
      string,
      {
        mes: string;
        juros: number;
        qtd: number;
        items: Array<any>;
      }
    >();
    for (const ev of jurosEventos(ops, emprestimos)) {
      const bucket =
        byMonth.get(ev.mes) || { mes: ev.mes, juros: 0, qtd: 0, items: [] };
      bucket.juros = round2(bucket.juros + ev.valor);
      bucket.qtd += 1;
      bucket.items.push({
        tipo: ev.tipo,
        cliente: ev.cliente,
        valor: ev.valor,
        data: ev.data,
        detalhe: ev.detalhe,
      });
      byMonth.set(ev.mes, bucket);
    }
    for (const b of byMonth.values()) {
      b.items.sort((x, y) => (y.data || "").localeCompare(x.data || ""));
    }
    const meses = Array.from(byMonth.values()).sort((a, b) =>
      b.mes.localeCompare(a.mes),
    );
    const total = round2(
      meses.reduce((acc, m) => acc + m.juros, 0),
    );
    return { total, meses };
  },

  // ---------------- Emprestimos ----------------
  calcEmprestimo: async (body: {
    valor_principal: number;
    taxa: number;
    periodo_taxa: "mensal" | "diaria";
    tipo_juros: "simples" | "composto";
    data_emprestimo?: string;
    prazo_dias: number;
  }) => {
    const juros_total = calcularJuros(
      body.valor_principal,
      body.prazo_dias,
      body.taxa,
      body.tipo_juros,
      body.periodo_taxa,
    );
    const valor_total = round2(body.valor_principal + juros_total);
    const base = parseDate(body.data_emprestimo || todayISO());
    const venc = new Date(base);
    venc.setDate(venc.getDate() + body.prazo_dias);
    return {
      valor_principal: round2(body.valor_principal),
      juros_total,
      valor_total,
      data_vencimento: venc.toISOString().slice(0, 10),
      prazo_dias: body.prazo_dias,
      taxa: body.taxa,
      periodo_taxa: body.periodo_taxa,
      tipo_juros: body.tipo_juros,
    };
  },

  listEmprestimos: async (): Promise<Emprestimo[]> => {
    const list = await getList<Emprestimo>(K_EMPRESTIMOS);
    return list.sort((a, b) =>
      (b.created_at || "").localeCompare(a.created_at || ""),
    );
  },

  getEmprestimo: async (id: string): Promise<Emprestimo> => {
    const list = await getList<Emprestimo>(K_EMPRESTIMOS);
    const e = list.find((x) => x.id === id);
    if (!e) throw new Error("Empréstimo não encontrado");
    return e;
  },

  createEmprestimo: async (body: {
    client_id?: string | null;
    client_name?: string;
    valor_principal: number;
    taxa: number;
    periodo_taxa: "mensal" | "diaria";
    tipo_juros: "simples" | "composto";
    data_emprestimo?: string;
    prazo_dias: number;
    despesa?: number;
    observacoes?: string;
  }): Promise<Emprestimo> => {
    const calc = await localdb.calcEmprestimo(body);
    // Auto-cadastra cliente quando só o nome foi digitado — mesmo comportamento
    // da tela de cheques.
    let effectiveClientId = body.client_id || null;
    let clientName = body.client_name || "";
    const trimmedNome = clientName.trim();
    if (!effectiveClientId && trimmedNome) {
      const clients = await getList<Client>(K_CLIENTS);
      const match = clients.find(
        (c) => c.nome.trim().toLowerCase() === trimmedNome.toLowerCase(),
      );
      if (match) {
        effectiveClientId = match.id;
        clientName = match.nome;
      } else {
        const novo = await localdb.createClient({ nome: trimmedNome });
        effectiveClientId = novo.id;
        clientName = novo.nome;
      }
    } else if (effectiveClientId) {
      const clients = await getList<Client>(K_CLIENTS);
      const c = clients.find((x) => x.id === effectiveClientId);
      if (c?.nome) clientName = c.nome;
    }
    const e: Emprestimo = {
      id: uid(),
      client_id: effectiveClientId,
      client_name: clientName,
      valor_principal: calc.valor_principal,
      taxa: body.taxa,
      periodo_taxa: body.periodo_taxa,
      tipo_juros: body.tipo_juros,
      data_emprestimo: body.data_emprestimo || todayISO(),
      prazo_dias: body.prazo_dias,
      data_vencimento: calc.data_vencimento,
      juros_total: calc.juros_total,
      valor_total: calc.valor_total,
      despesa: round2(body.despesa || 0),
      observacoes: body.observacoes || "",
      status: "aberto",
      data_quitacao: null,
      created_at: nowISO(),
      juros_pago: 0,
      juros_pendente: 0,
      juros_pagamentos: [],
      amortizacoes: [],
    };
    const list = await getList<Emprestimo>(K_EMPRESTIMOS);
    list.push(e);
    await setList(K_EMPRESTIMOS, list);
    return e;
  },

  editEmprestimo: async (
    id: string,
    body: Partial<{
      client_id: string | null;
      client_name: string;
      valor_principal: number;
      taxa: number;
      periodo_taxa: "mensal" | "diaria";
      tipo_juros: "simples" | "composto";
      data_emprestimo: string;
      prazo_dias: number;
      despesa: number;
      observacoes: string;
    }>,
  ): Promise<Emprestimo> => {
    const list = await getList<Emprestimo>(K_EMPRESTIMOS);
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error("Empréstimo não encontrado");
    const cur = list[idx];
    const merged = { ...cur, ...body };
    const calc = await localdb.calcEmprestimo({
      valor_principal: merged.valor_principal,
      taxa: merged.taxa,
      periodo_taxa: merged.periodo_taxa,
      tipo_juros: merged.tipo_juros,
      data_emprestimo: merged.data_emprestimo,
      prazo_dias: merged.prazo_dias,
    });
    list[idx] = {
      ...cur,
      ...body,
      valor_principal: calc.valor_principal,
      juros_total: calc.juros_total,
      valor_total: calc.valor_total,
      data_vencimento: calc.data_vencimento,
    } as Emprestimo;
    await setList(K_EMPRESTIMOS, list);
    return list[idx];
  },

  deleteEmprestimo: async (id: string): Promise<{ ok: true }> => {
    const list = await getList<Emprestimo>(K_EMPRESTIMOS);
    await setList(K_EMPRESTIMOS, list.filter((x) => x.id !== id));
    return { ok: true };
  },

  quitarEmprestimo: async (id: string): Promise<Emprestimo> => {
    const list = await getList<Emprestimo>(K_EMPRESTIMOS);
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error("Empréstimo não encontrado");
    list[idx].status = "quitado";
    list[idx].data_quitacao = todayISO();
    // Lança no caixa os juros recebidos na quitação (mesma conta da tela: Juros hoje)
    const jurosQuit = jurosHojeEmprestimo(list[idx]);
    const pendQuit = list[idx].juros_pendente || 0;
    if (jurosQuit > 0) {
      list[idx].juros_pagamentos = [
        ...(list[idx].juros_pagamentos || []),
        // `pendente` = parte que cobre renovações não pagas (já contadas no total de juros)
        { tipo: "quitacao", valor: jurosQuit, data: todayISO(), pendente: pendQuit } as any,
      ];
      list[idx].juros_pago = round2((list[idx].juros_pago || 0) + jurosQuit);
      list[idx].juros_pendente = 0;
    }
    await setList(K_EMPRESTIMOS, list);
    return list[idx];
  },

  reabrirEmprestimo: async (id: string): Promise<Emprestimo> => {
    const list = await getList<Emprestimo>(K_EMPRESTIMOS);
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error("Empréstimo não encontrado");
    list[idx].status = "aberto";
    list[idx].data_quitacao = null;
    // Desfaz o lançamento de juros feito na quitação
    const pgs = (list[idx].juros_pagamentos || []) as any[];
    const quits = pgs.filter((p) => p?.tipo === "quitacao");
    const quit = quits.reduce((a, p) => a + Number(p.valor || 0), 0);
    if (quit > 0) {
      list[idx].juros_pagamentos = pgs.filter((p) => p?.tipo !== "quitacao");
      list[idx].juros_pago = round2(Math.max(0, (list[idx].juros_pago || 0) - quit));
      list[idx].juros_pendente = round2(
        (list[idx].juros_pendente || 0) + quits.reduce((a, p) => a + Number(p.pendente || 0), 0),
      );
    }
    await setList(K_EMPRESTIMOS, list);
    return list[idx];
  },

  amortizarEmprestimo: async (
    id: string,
    valor: number,
  ): Promise<Emprestimo> => {
    if (!valor || valor <= 0) throw new Error("Valor inválido");
    const list = await getList<Emprestimo>(K_EMPRESTIMOS);
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error("Empréstimo não encontrado");
    const e = list[idx];
    const amort = Math.min(valor, e.valor_principal);
    e.valor_principal = round2(e.valor_principal - amort);
    e.amortizacoes = e.amortizacoes || [];
    e.amortizacoes.push({ valor: amort, data: todayISO() });
    e.valor_total = round2(e.valor_principal + (e.juros_total || 0));
    if (e.valor_principal <= 0.001) {
      e.status = "quitado";
      e.data_quitacao = todayISO();
    }
    list[idx] = e;
    await setList(K_EMPRESTIMOS, list);
    return e;
  },

  deleteAmortizacaoEmprestimo: async (
    id: string,
    aidx: number,
  ): Promise<Emprestimo> => {
    const list = await getList<Emprestimo>(K_EMPRESTIMOS);
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error("Empréstimo não encontrado");
    const e = list[idx];
    const arr = e.amortizacoes || [];
    if (!arr[aidx]) throw new Error("Amortização não encontrada");
    const removed = arr.splice(aidx, 1)[0];
    e.valor_principal = round2(e.valor_principal + (removed?.valor || 0));
    e.amortizacoes = arr;
    e.valor_total = round2(e.valor_principal + (e.juros_total || 0));
    if (e.valor_principal > 0.001 && e.status === "quitado") {
      e.status = "aberto";
      e.data_quitacao = null;
    }
    list[idx] = e;
    await setList(K_EMPRESTIMOS, list);
    return e;
  },

  receberJurosEmprestimo: async (
    id: string,
    prazoExtra?: number,
    valor?: number,
  ): Promise<Emprestimo> => {
    const list = await getList<Emprestimo>(K_EMPRESTIMOS);
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error("Empréstimo não encontrado");
    const e = list[idx];
    const pago =
      valor !== undefined && valor > 0
        ? valor
        : (e.juros_total || 0) - (e.juros_pago || 0);
    if (pago <= 0) throw new Error("Nada a receber");
    e.juros_pago = round2((e.juros_pago || 0) + pago);
    e.juros_pagamentos = e.juros_pagamentos || [];
    const vencAntes = e.data_vencimento;
    if (prazoExtra && prazoExtra > 0) {
      e.data_vencimento = shiftVencimento(e.data_vencimento, prazoExtra);
      e.prazo_dias = (e.prazo_dias || 0) + prazoExtra;
    }
    e.juros_pagamentos.push({
      valor: pago,
      data: todayISO(),
      tipo: "juros",
      prazo_extra: prazoExtra || 0,
      ...(prazoExtra && prazoExtra > 0
        ? { vencimento_anterior: vencAntes, vencimento_novo: e.data_vencimento }
        : {}),
    });
    list[idx] = e;
    await setList(K_EMPRESTIMOS, list);
    return e;
  },

  prorrogarEmprestimo: async (
    id: string,
    dias: 15 | 30,
    pagarAgora: boolean,
  ): Promise<Emprestimo> => {
    const list = await getList<Emprestimo>(K_EMPRESTIMOS);
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error("Empréstimo não encontrado");
    const e = list[idx];
    const jurosExtra = calcularJuros(
      e.valor_principal,
      dias,
      e.taxa,
      e.tipo_juros,
      e.periodo_taxa,
    );
    const vencAnterior = e.data_vencimento;
    e.data_vencimento = shiftVencimento(e.data_vencimento, dias);
    e.prazo_dias = (e.prazo_dias || 0) + dias;
    e.juros_pagamentos = e.juros_pagamentos || [];
    if (pagarAgora) {
      e.juros_pago = round2((e.juros_pago || 0) + jurosExtra);
      e.juros_pagamentos.push({
        tipo: "rolagem",
        pagar_agora: true,
        dias,
        valor: jurosExtra,
        data: todayISO(),
        vencimento_anterior: vencAnterior,
        vencimento_novo: e.data_vencimento,
      });
    } else {
      e.juros_pendente = round2((e.juros_pendente || 0) + jurosExtra);
      e.juros_pagamentos.push({
        tipo: "rolagem",
        pagar_agora: false,
        dias,
        valor: jurosExtra,
        data: todayISO(),
        vencimento_anterior: vencAnterior,
        vencimento_novo: e.data_vencimento,
      });
    }
    list[idx] = e;
    await setList(K_EMPRESTIMOS, list);
    return e;
  },

  deletePagamentoEmprestimo: async (
    id: string,
    pidx: number,
  ): Promise<Emprestimo> => {
    const list = await getList<Emprestimo>(K_EMPRESTIMOS);
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error("Empréstimo não encontrado");
    const e = list[idx];
    const arr = e.juros_pagamentos || [];
    if (!arr[pidx]) throw new Error("Pagamento não encontrado");
    const removed = arr.splice(pidx, 1)[0];
    const val = Number(removed?.valor || 0);
    if (removed?.tipo === "rolagem") {
      if (removed.dias || removed.vencimento_novo) {
        e.data_vencimento = unshiftVencimento(e.data_vencimento, removed, Number(removed.dias));
        e.prazo_dias = Math.max(0, (e.prazo_dias || 0) - Number(removed.dias || 0));
      } else if (removed.vencimento_anterior) {
        e.data_vencimento = removed.vencimento_anterior;
      }
      if (removed.pagar_agora) {
        e.juros_pago = round2(Math.max(0, (e.juros_pago || 0) - val));
      } else {
        e.juros_pendente = round2(Math.max(0, (e.juros_pendente || 0) - val));
      }
    } else if (removed?.tipo === "juros") {
      e.juros_pago = round2(Math.max(0, (e.juros_pago || 0) - val));
      if (removed.prazo_extra && removed.prazo_extra > 0) {
        e.data_vencimento = unshiftVencimento(e.data_vencimento, removed, Number(removed.prazo_extra));
        e.prazo_dias = Math.max(
          0,
          (e.prazo_dias || 0) - Number(removed.prazo_extra),
        );
      }
    } else {
      e.juros_pago = round2(Math.max(0, (e.juros_pago || 0) - val));
    }
    e.juros_pagamentos = arr;
    list[idx] = e;
    await setList(K_EMPRESTIMOS, list);
    return e;
  },

  zerarJurosPendenteEmprestimo: async (id: string): Promise<Emprestimo> => {
    const list = await getList<Emprestimo>(K_EMPRESTIMOS);
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error("Empréstimo não encontrado");
    list[idx].juros_pendente = 0;
    await setList(K_EMPRESTIMOS, list);
    return list[idx];
  },

  // ---------------- Despesas ----------------
  listDespesas: async (): Promise<Despesa[]> => {
    const list = await getList<Despesa>(K_DESPESAS);
    return list.sort((a, b) =>
      (b.data || "").localeCompare(a.data || ""),
    );
  },
  createDespesa: async (body: Partial<Despesa>): Promise<Despesa> => {
    const d: Despesa = {
      id: uid(),
      descricao: body.descricao || "",
      valor: round2(body.valor || 0),
      categoria: body.categoria || "Geral",
      tipo: body.tipo || "variavel",
      data: body.data || todayISO(),
      vencimento: body.vencimento,
      pago: !!body.pago,
      data_pagamento: body.data_pagamento || null,
      recorrente: !!body.recorrente,
      recorrencia: body.recorrencia,
      observacoes: body.observacoes || "",
      created_at: nowISO(),
    };
    const list = await getList<Despesa>(K_DESPESAS);
    list.push(d);
    await setList(K_DESPESAS, list);
    return d;
  },
  updateDespesa: async (id: string, body: Partial<Despesa>): Promise<Despesa> => {
    const list = await getList<Despesa>(K_DESPESAS);
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error("Despesa não encontrada");
    list[idx] = { ...list[idx], ...body, id } as Despesa;
    await setList(K_DESPESAS, list);
    return list[idx];
  },
  deleteDespesa: async (id: string): Promise<{ ok: true }> => {
    const list = await getList<Despesa>(K_DESPESAS);
    await setList(K_DESPESAS, list.filter((x) => x.id !== id));
    return { ok: true };
  },
  pagarDespesa: async (id: string): Promise<Despesa> => {
    const list = await getList<Despesa>(K_DESPESAS);
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error("Despesa não encontrada");
    list[idx].pago = true;
    list[idx].data_pagamento = todayISO();
    await setList(K_DESPESAS, list);
    return list[idx];
  },

  // ---------------- Notas ----------------
  listNotas: async (): Promise<Nota[]> => {
    const list = await getList<Nota>(K_NOTAS);
    return list.sort((a, b) => {
      // fixadas primeiro
      if (!!b.fixada !== !!a.fixada) return b.fixada ? 1 : -1;
      return (b.created_at || "").localeCompare(a.created_at || "");
    });
  },
  createNota: async (body: Partial<Nota>): Promise<Nota> => {
    const n: Nota = {
      id: uid(),
      titulo: body.titulo || "",
      conteudo: body.conteudo || "",
      cor: body.cor || "amarelo",
      fixada: !!body.fixada,
      concluida: !!body.concluida,
      created_at: nowISO(),
      updated_at: nowISO(),
    };
    const list = await getList<Nota>(K_NOTAS);
    list.push(n);
    await setList(K_NOTAS, list);
    return n;
  },
  updateNota: async (id: string, body: Partial<Nota>): Promise<Nota> => {
    const list = await getList<Nota>(K_NOTAS);
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error("Nota não encontrada");
    list[idx] = { ...list[idx], ...body, id, updated_at: nowISO() } as Nota;
    await setList(K_NOTAS, list);
    return list[idx];
  },
  deleteNota: async (id: string): Promise<{ ok: true }> => {
    const list = await getList<Nota>(K_NOTAS);
    await setList(K_NOTAS, list.filter((x) => x.id !== id));
    return { ok: true };
  },

  // ---------------- Movimentos de Caixa ----------------
  listMovimentos: async (): Promise<Movimento[]> => {
    const list = await getList<Movimento>(K_MOVIMENTOS);
    return list.sort((a, b) =>
      (b.data || "").localeCompare(a.data || ""),
    );
  },
  criarMovimento: async (body: Partial<Movimento>): Promise<Movimento> => {
    const m: Movimento = {
      id: uid(),
      tipo: (body.tipo as any) || "aporte",
      valor: round2(body.valor || 0),
      descricao: body.descricao || "",
      data: body.data || todayISO(),
      vencimento: body.vencimento,
      pago: !!body.pago,
      categoria: body.categoria,
      repete: body.repete ?? null,
      qtd_parcelas: body.qtd_parcelas ?? null,
      parcela_num: body.parcela_num ?? null,
      parent_id: body.parent_id ?? null,
      serie_id: body.serie_id ?? null,
      serie_tipo: body.serie_tipo ?? null,
      created_at: nowISO(),
    };
    const list = await getList<Movimento>(K_MOVIMENTOS);
    list.push(m);
    await setList(K_MOVIMENTOS, list);
    return m;
  },
  deleteMovimento: async (id: string): Promise<{ ok: true }> => {
    const list = await getList<Movimento>(K_MOVIMENTOS);
    await setList(K_MOVIMENTOS, list.filter((x) => x.id !== id));
    return { ok: true };
  },
  updateMovimento: async (id: string, body: Partial<Movimento>): Promise<Movimento> => {
    const list = await getList<Movimento>(K_MOVIMENTOS);
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error("Movimento não encontrado");
    list[idx] = { ...list[idx], ...body, id } as Movimento;
    await setList(K_MOVIMENTOS, list);
    return list[idx];
  },

  // ---------------- Backup / Restore ----------------
  exportAll: async () => {
    const [clients, operations, emprestimos, despesas, notas, movimentos] =
      await Promise.all([
        getList<Client>(K_CLIENTS),
        getList<Operacao>(K_OPERATIONS),
        getList<Emprestimo>(K_EMPRESTIMOS),
        getList<Despesa>(K_DESPESAS),
        getList<Nota>(K_NOTAS),
        getList<Movimento>(K_MOVIMENTOS),
      ]);
    return {
      clients,
      operations,
      emprestimos,
      despesas,
      notas,
      movimentos,
      pix: JSON.parse((await AsyncStorage.getItem("jurosa.pix.v1")) || "null"),
      exported_at: nowISO(),
      version: 2,
    };
  },

  importAll: async (payload: {
    clients?: Client[];
    operations?: Operacao[];
    emprestimos?: Emprestimo[];
    despesas?: Despesa[];
    notas?: Nota[];
    movimentos?: Movimento[];
    pix?: { chave: string; empresa: string } | null;
  }): Promise<{
    clients: number;
    operations: number;
    emprestimos: number;
    despesas: number;
    notas: number;
    movimentos: number;
  }> => {
    if (!payload || typeof payload !== "object") {
      throw new Error("Arquivo inválido");
    }
    const sections: Array<[string, any[] | undefined, (x: any) => boolean]> = [
      [
        "clients",
        payload.clients,
        (c) => c && typeof c.id === "string" && typeof c.nome === "string",
      ],
      [
        "operations",
        payload.operations,
        (o) =>
          o &&
          typeof o.id === "string" &&
          Array.isArray(o.cheques) &&
          typeof o.total_bruto === "number",
      ],
      [
        "emprestimos",
        payload.emprestimos,
        (e) =>
          e &&
          typeof e.id === "string" &&
          typeof e.valor_principal === "number",
      ],
      [
        "despesas",
        payload.despesas,
        (d) => d && typeof d.id === "string" && typeof d.valor === "number",
      ],
      [
        "notas",
        payload.notas,
        (n) => n && typeof n.id === "string" && typeof n.conteudo === "string",
      ],
      [
        "movimentos",
        payload.movimentos,
        (m) => m && typeof m.id === "string" && typeof m.valor === "number",
      ],
    ];
    const any = sections.some(([, arr]) => Array.isArray(arr));
    if (!any) {
      throw new Error("Arquivo inválido: nenhuma coleção reconhecida");
    }
    const keyMap: Record<string, string> = {
      clients: K_CLIENTS,
      operations: K_OPERATIONS,
      emprestimos: K_EMPRESTIMOS,
      despesas: K_DESPESAS,
      notas: K_NOTAS,
      movimentos: K_MOVIMENTOS,
    };
    const counts: Record<string, number> = {
      clients: 0,
      operations: 0,
      emprestimos: 0,
      despesas: 0,
      notas: 0,
      movimentos: 0,
    };
    for (const [name, arr, validator] of sections) {
      if (!Array.isArray(arr)) continue;
      const clean = arr.filter(validator);
      if (arr.length > 0 && clean.length === 0) {
        throw new Error(
          `Arquivo inválido: formato de ${name} não reconhecido`,
        );
      }
      await setList(keyMap[name], clean);
      counts[name] = clean.length;
    }
    if (payload.pix && typeof payload.pix.chave === "string") {
      await AsyncStorage.setItem("jurosa.pix.v1", JSON.stringify(payload.pix));
    }
    return counts as any;
  },

  wipeAll: async (): Promise<void> => {
    await AsyncStorage.multiRemove([
      K_CLIENTS,
      K_OPERATIONS,
      K_EMPRESTIMOS,
      K_DESPESAS,
      K_NOTAS,
      K_MOVIMENTOS,
    ]);
  },
};
