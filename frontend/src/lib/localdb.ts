// Local-only data store (offline-first). Mirrors the backend API shape but uses
// AsyncStorage as the single source of truth. Everything runs on-device.
import AsyncStorage from "@react-native-async-storage/async-storage";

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
      if (removed.dias) {
        const venc = parseDate(ch.vencimento);
        venc.setDate(venc.getDate() - Number(removed.dias));
        ch.vencimento = venc.toISOString().slice(0, 10);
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
    const venc = parseDate(ch.vencimento);
    venc.setDate(venc.getDate() + dias);
    ch.vencimento = venc.toISOString().slice(0, 10);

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
    const [ops, clients] = await Promise.all([
      getList<Operacao>(K_OPERATIONS),
      getList<Client>(K_CLIENTS),
    ]);

    let cheques_operado = 0;
    let cheques_juros = 0;
    let cheques_liquido = 0;
    let cheques_qtd = 0;
    let cheques_recebidos_face = 0;
    let cheques_recebidos_qtd = 0;
    let cheques_aberto_face = 0;
    let cheques_aberto_qtd = 0;
    let despesas_total = 0;

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
      .toISOString()
      .slice(0, 10);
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
        mes_juros += op.total_juros;
        mes_operacoes += 1;
      }
      for (const ch of op.cheques) {
        if (ch.recebido) {
          cheques_recebidos_face += ch.valor;
          cheques_recebidos_qtd += 1;
        } else {
          cheques_aberto_face += ch.valor;
          cheques_aberto_qtd += 1;
        }
      }
    }

    const saldo_a_receber = cheques_aberto_face;
    const juros_a_receber = round2(
      ops.reduce((acc, op) => {
        let s = 0;
        for (const ch of op.cheques)
          if (!ch.recebido) s += ch.juros || 0;
        return acc + s;
      }, 0),
    );

    const stats: DashboardStats = {
      capital_emprestado: round2(cheques_liquido),
      saldo_a_receber: round2(saldo_a_receber),
      juros_total: round2(cheques_juros),
      juros_a_receber,
      despesas_total: round2(despesas_total),
      liquido_empresa: round2(cheques_juros - despesas_total),
      saldo_caixa: 0,
      entradas_caixa: 0,
      saidas_caixa: 0,
      cheques_operado: round2(cheques_operado),
      cheques_juros: round2(cheques_juros),
      cheques_liquido: round2(cheques_liquido),
      cheques_qtd,
      cheques_recebidos_face: round2(cheques_recebidos_face),
      cheques_recebidos_qtd,
      cheques_aberto_face: round2(cheques_aberto_face),
      cheques_aberto_qtd,
      emprestimos_principal: 0,
      emprestimos_juros: 0,
      emprestimos_qtd: 0,
      emprestimos_abertos: 0,
      mes_volume: round2(mes_volume),
      mes_juros: round2(mes_juros),
      mes_operacoes,
      total_clientes: clients.length,
      juros_total_consolidado: round2(cheques_juros),
      juros_recebido_consolidado: 0,
      juros_a_receber_consolidado: juros_a_receber,
      valor_a_receber_bruto: round2(saldo_a_receber),
    };
    return stats;
  },

  // ---------------- Reports (Histórico, Devedores, Pagas) ----------------
  dividas: async () => {
    const [ops, clients] = await Promise.all([
      getList<Operacao>(K_OPERATIONS),
      getList<Client>(K_CLIENTS),
    ]);
    const clientById = new Map(clients.map((c) => [c.id, c]));
    const today = todayISO();
    const items: any[] = [];
    let total_aberto = 0;
    let total_vencido = 0;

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
        items.push({
          type: "cheque",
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
        if (vencido) total_vencido += ch.valor;
      }
    }
    items.sort(
      (a, b) =>
        parseDate(a.vencimento).getTime() - parseDate(b.vencimento).getTime(),
    );
    return {
      total_aberto: round2(total_aberto),
      total_vencido: round2(total_vencido),
      qtd: items.length,
      items,
    };
  },

  dividasPagas: async () => {
    const [ops, clients] = await Promise.all([
      getList<Operacao>(K_OPERATIONS),
      getList<Client>(K_CLIENTS),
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
    items.sort((a, b) => (b.data || "").localeCompare(a.data || ""));
    return { total: round2(total), qtd: items.length, items };
  },

  devedores: async () => {
    const [ops, clients] = await Promise.all([
      getList<Operacao>(K_OPERATIONS),
      getList<Client>(K_CLIENTS),
    ]);
    const clientById = new Map(clients.map((c) => [c.id, c]));
    const map = new Map<
      string,
      {
        client_id: string | null;
        client_name: string;
        cheques_qtd: number;
        cheques_valor: number;
        emp_qtd: number;
        emp_valor: number;
        total: number;
      }
    >();
    for (const op of ops) {
      for (const ch of op.cheques) {
        if (ch.recebido) continue;
        const cid = op.client_id || "__anon__";
        const cname =
          op.client_name ||
          (op.client_id ? clientById.get(op.client_id)?.nome : null) ||
          "Sem cliente";
        const row =
          map.get(cid) ||
          {
            client_id: op.client_id || null,
            client_name: cname,
            cheques_qtd: 0,
            cheques_valor: 0,
            emp_qtd: 0,
            emp_valor: 0,
            total: 0,
          };
        row.cheques_qtd += 1;
        row.cheques_valor = round2(row.cheques_valor + ch.valor);
        row.total = round2(row.cheques_valor + row.emp_valor);
        map.set(cid, row);
      }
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
    const ops = await getList<Operacao>(K_OPERATIONS);
    const byMonth = new Map<
      string,
      {
        mes: string;
        juros: number;
        qtd: number;
        items: Array<any>;
      }
    >();
    for (const op of ops) {
      const mes = (op.data_operacao || "").slice(0, 7);
      if (!mes) continue;
      const bucket =
        byMonth.get(mes) || { mes, juros: 0, qtd: 0, items: [] };
      bucket.juros = round2(bucket.juros + (op.total_juros || 0));
      bucket.qtd += 1;
      bucket.items.push({
        tipo: "cheque",
        cliente: op.client_name || "Sem cliente",
        valor: op.total_juros || 0,
        data: op.data_operacao,
        detalhe: `${op.cheques.length} cheque(s)`,
      });
      byMonth.set(mes, bucket);
    }
    const meses = Array.from(byMonth.values()).sort((a, b) =>
      b.mes.localeCompare(a.mes),
    );
    const total = round2(
      meses.reduce((acc, m) => acc + m.juros, 0),
    );
    return { total, meses };
  },

  // ---------------- Backup / Restore ----------------
  exportAll: async (): Promise<{
    clients: Client[];
    operations: Operacao[];
    exported_at: string;
    version: number;
  }> => {
    const [clients, operations] = await Promise.all([
      getList<Client>(K_CLIENTS),
      getList<Operacao>(K_OPERATIONS),
    ]);
    return {
      clients,
      operations,
      exported_at: nowISO(),
      version: 1,
    };
  },

  importAll: async (payload: {
    clients?: Client[];
    operations?: Operacao[];
  }): Promise<{ clients: number; operations: number }> => {
    if (!payload || typeof payload !== "object") {
      throw new Error("Arquivo inválido");
    }
    const hasClients = Array.isArray(payload.clients);
    const hasOperations = Array.isArray(payload.operations);
    if (!hasClients && !hasOperations) {
      throw new Error("Arquivo inválido: não contém clientes nem operações");
    }
    const validClient = (c: any) =>
      c && typeof c.id === "string" && typeof c.nome === "string";
    const validOp = (o: any) =>
      o &&
      typeof o.id === "string" &&
      Array.isArray(o.cheques) &&
      typeof o.total_bruto === "number";

    let cleanClients: Client[] | null = null;
    if (hasClients) {
      const all = payload.clients as any[];
      const good = all.filter(validClient);
      if (all.length > 0 && good.length === 0) {
        throw new Error(
          "Arquivo inválido: formato dos clientes não reconhecido",
        );
      }
      cleanClients = good;
    }
    let cleanOps: Operacao[] | null = null;
    if (hasOperations) {
      const all = payload.operations as any[];
      const good = all.filter(validOp);
      if (all.length > 0 && good.length === 0) {
        throw new Error(
          "Arquivo inválido: formato das operações não reconhecido",
        );
      }
      cleanOps = good;
    }

    // Só sobrescreve as coleções presentes no arquivo.
    if (cleanClients !== null) await setList(K_CLIENTS, cleanClients);
    if (cleanOps !== null) await setList(K_OPERATIONS, cleanOps);

    return {
      clients: cleanClients?.length || 0,
      operations: cleanOps?.length || 0,
    };
  },

  wipeAll: async (): Promise<void> => {
    await AsyncStorage.multiRemove([K_CLIENTS, K_OPERATIONS]);
  },
};
