// Thin API wrapper for the Juro.SA backend.

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;

const url = (path: string) => `${BASE}/api${path}`;

// Token storage: holds the current Bearer token (JWT or Google session_token).
// AuthContext calls setAuthToken(token | null) on login/logout.
let _authToken: string | null = null;
export const setAuthToken = (token: string | null) => {
  _authToken = token;
};
export const getAuthToken = () => _authToken;

const authHeaders = (extra?: Record<string, string>): Record<string, string> => {
  const h: Record<string, string> = { ...(extra || {}) };
  if (_authToken) h["Authorization"] = `Bearer ${_authToken}`;
  return h;
};

// Authenticated fetch — adds Bearer token + sane defaults.
const afetch = (input: string, init?: RequestInit) => {
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (_authToken) headers["Authorization"] = `Bearer ${_authToken}`;
  return fetch(input, { ...init, headers });
};

const handle = async (res: Response) => {
  if (!res.ok) {
    const text = await res.text();
    // Anexa o status para o frontend conseguir detectar 402 (Premium)
    const err: Error & { status?: number; body?: string } = new Error(text || `HTTP ${res.status}`);
    err.status = res.status;
    err.body = text;
    throw err;
  }
  return res.json();
};

// Helper para detectar erro de assinatura expirada
export const isPremiumRequiredError = (e: unknown): boolean => {
  const err = e as { status?: number };
  return !!err && err.status === 402;
};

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
  // Juros consolidados (cheques + empréstimos)
  juros_total_consolidado: number;
  juros_recebido_consolidado: number;
  juros_a_receber_consolidado: number;
  valor_a_receber_bruto: number;
};

export const api = {
  calc: (body: {
    cheques: Cheque[];
    tipo_juros: "simples" | "composto";
    taxa: number;
    periodo_taxa: "mensal" | "diaria";
    data_operacao?: string;
  }) =>
    afetch(url("/calc"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle),

  // clients
  listClients: (): Promise<Client[]> => afetch(url("/clients")).then(handle),
  createClient: (body: { nome: string; cpf?: string; telefone?: string }) =>
    afetch(url("/clients"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle),
  deleteClient: (id: string) =>
    afetch(url(`/clients/${id}`), { method: "DELETE" }).then(handle),
  updateClient: (id: string, body: { nome?: string; cpf?: string; telefone?: string }) =>
    afetch(url(`/clients/${id}`), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle),

  // operations (troca de cheques)
  listOperations: (): Promise<Operacao[]> => afetch(url("/operations")).then(handle),
  getOperation: (id: string): Promise<Operacao> =>
    afetch(url(`/operations/${id}`)).then(handle),
  createOperation: (body: {
    client_id?: string | null;
    client_name?: string;
    cheques: Cheque[];
    tipo_juros: "simples" | "composto";
    taxa: number;
    periodo_taxa: "mensal" | "diaria";
    data_operacao?: string;
    despesa?: number;
    observacoes?: string;
  }): Promise<Operacao> =>
    afetch(url("/operations"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle),
  deleteOperation: (id: string) =>
    afetch(url(`/operations/${id}`), { method: "DELETE" }).then(handle),
  updateOperation: (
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
  ): Promise<Operacao> =>
    afetch(url(`/operations/${id}`), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle),
  receberCheque: (opId: string, idx: number): Promise<Operacao> =>
    afetch(url(`/operations/${opId}/cheques/${idx}/receber`), { method: "POST" }).then(handle),
  devolverCheque: (opId: string, idx: number): Promise<Operacao> =>
    afetch(url(`/operations/${opId}/cheques/${idx}/devolver`), { method: "POST" }).then(handle),
  receberJurosCheque: (opId: string, idx: number, valor?: number): Promise<Operacao> =>
    afetch(url(`/operations/${opId}/cheques/${idx}/receber-juros${valor !== undefined ? `?valor=${valor}` : ""}`), { method: "POST" }).then(handle),
  prorrogarCheque: (opId: string, idx: number, dias: 15 | 30, pagarAgora: boolean): Promise<Operacao> =>
    afetch(url(`/operations/${opId}/cheques/${idx}/prorrogar?dias=${dias}&pagar_agora=${pagarAgora}`), { method: "POST" }).then(handle),
  deletePagamentoCheque: (opId: string, idx: number, pidx: number): Promise<Operacao> =>
    afetch(url(`/operations/${opId}/cheques/${idx}/pagamentos/${pidx}`), { method: "DELETE" }).then(handle),
  amortizarEmprestimo: (id: string, valor: number): Promise<Emprestimo> =>
    afetch(url(`/emprestimos/${id}/amortizar?valor=${valor}`), { method: "POST" }).then(handle),
  deleteAmortizacaoEmprestimo: (id: string, idx: number): Promise<Emprestimo> =>
    afetch(url(`/emprestimos/${id}/amortizacoes/${idx}`), { method: "DELETE" }).then(handle),
  amortizarCheque: (opId: string, idx: number, valor: number): Promise<Operacao> =>
    afetch(url(`/operations/${opId}/cheques/${idx}/amortizar?valor=${valor}`), { method: "POST" }).then(handle),
  deleteAmortizacaoCheque: (opId: string, idx: number, aidx: number): Promise<Operacao> =>
    afetch(url(`/operations/${opId}/cheques/${idx}/amortizacoes/${aidx}`), { method: "DELETE" }).then(handle),
  quitarChequeAntecipado: (opId: string, idx: number): Promise<Operacao> =>
    afetch(url(`/operations/${opId}/cheques/${idx}/quitar-antecipado`), { method: "POST" }).then(handle),
  editEmprestimo: (id: string, body: Partial<{ valor_principal: number; taxa: number; prazo_dias: number; periodo_taxa: "mensal"|"diaria"; tipo_juros: "simples"|"composto"; despesa: number; observacoes: string; }>): Promise<Emprestimo> =>
    afetch(url(`/emprestimos/${id}`), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(handle),
  receberJurosEmprestimo: (id: string, prazoExtra?: number, valor?: number): Promise<Emprestimo> => {
    const params: string[] = [];
    if (prazoExtra) params.push(`prazo_dias_extra=${prazoExtra}`);
    if (valor !== undefined && valor !== null) params.push(`valor=${valor}`);
    const qs = params.length ? `?${params.join("&")}` : "";
    return afetch(url(`/emprestimos/${id}/receber-juros${qs}`), { method: "POST" }).then(handle);
  },
  prorrogarEmprestimo: (id: string, dias: 15 | 30, pagarAgora: boolean): Promise<Emprestimo> =>
    afetch(url(`/emprestimos/${id}/prorrogar?dias=${dias}&pagar_agora=${pagarAgora}`), { method: "POST" }).then(handle),
  dividas: (): Promise<{
    total_aberto: number;
    total_vencido: number;
    qtd: number;
    items: Array<{
      type: "cheque" | "emprestimo";
      id: string;
      op_id?: string;
      idx?: number;
      client_id?: string | null;
      client_name: string;
      telefone?: string;
      valor: number;
      principal?: number;
      juros: number;
      juros_pago?: number;
      vencimento: string;
      dias_para_vencer: number;
      vencido: boolean;
      label: string;
      observacao?: string;
    }>;
  }> => afetch(url("/dividas")).then(handle),
  registerPush: (body: { user_id: string; platform: string; device_token: string }) =>
    afetch(url("/register-push"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle),
  notifyDue: (user_id: string) =>
    afetch(url(`/notify-due?user_id=${encodeURIComponent(user_id)}`), { method: "POST" }).then(handle),

  // empréstimos
  calcEmprestimo: (body: {
    valor_principal: number;
    taxa: number;
    periodo_taxa: "mensal" | "diaria";
    tipo_juros: "simples" | "composto";
    prazo_dias: number;
    data_emprestimo?: string;
  }): Promise<{
    valor_principal: number;
    juros_total: number;
    valor_total: number;
    data_vencimento: string;
    prazo_dias: number;
  }> =>
    afetch(url("/emprestimos/calc"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle),
  listEmprestimos: (): Promise<Emprestimo[]> => afetch(url("/emprestimos")).then(handle),
  getEmprestimo: (id: string): Promise<Emprestimo> =>
    afetch(url(`/emprestimos/${id}`)).then(handle),
  createEmprestimo: (body: {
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
  }): Promise<Emprestimo> =>
    afetch(url("/emprestimos"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle),
  quitarEmprestimo: (id: string): Promise<Emprestimo> =>
    afetch(url(`/emprestimos/${id}/quitar`), { method: "POST" }).then(handle),
  reabrirEmprestimo: (id: string): Promise<Emprestimo> =>
    afetch(url(`/emprestimos/${id}/reabrir`), { method: "POST" }).then(handle),
  deleteEmprestimo: (id: string) =>
    afetch(url(`/emprestimos/${id}`), { method: "DELETE" }).then(handle),

  dashboard: (): Promise<DashboardStats> => afetch(url("/dashboard")).then(handle),

  deletePagamentoEmprestimo: (eid: string, idx: number): Promise<Emprestimo> =>
    afetch(url(`/emprestimos/${eid}/pagamentos/${idx}`), { method: "DELETE" }).then(handle),

  deleteAmortizacaoEmprestimo: (eid: string, idx: number): Promise<Emprestimo> =>
    afetch(url(`/emprestimos/${eid}/amortizacoes/${idx}`), { method: "DELETE" }).then(handle),

  zerarJurosPendenteEmprestimo: (eid: string): Promise<Emprestimo> =>
    afetch(url(`/emprestimos/${eid}/zerar-pendente`), { method: "POST" }).then(handle),

  jurosPorMes: (): Promise<{
    total: number;
    meses: Array<{
      mes: string;
      juros: number;
      qtd: number;
      items: Array<{
        tipo: "cheque" | "emprestimo";
        cliente: string;
        valor: number;
        data: string;
        detalhe: string;
      }>;
    }>;
  }> => afetch(url("/juros-por-mes")).then(handle),

  criarMovimento: (body: { tipo: "aporte" | "retirada" | "despesa"; valor: number; descricao?: string; vencimento?: string | null; pago?: boolean }) =>
    afetch(url("/movimentos"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle),

  dividasPagas: (): Promise<{
    total: number;
    qtd: number;
    items: Array<{
      type: "cheque" | "emprestimo";
      id: string;
      op_id?: string;
      idx?: number;
      client_id?: string | null;
      client_name: string;
      valor: number;
      valor_principal?: number;
      juros: number;
      juros_pago?: number;
      liquido?: number;
      data: string;
      data_operacao?: string;
      data_recebimento?: string;
      data_quitacao?: string;
      data_emprestimo?: string;
      data_vencimento?: string;
      vencimento?: string;
      dias_usados?: number;
      prazo_dias?: number;
      label: string;
      banco?: string;
      observacao?: string;
      observacoes?: string;
      antecipado?: boolean;
      juros_pagamentos?: Array<{ valor: number; data: string; dias_usados?: number; tipo?: string }>;
    }>;
  }> => afetch(url("/dividas-pagas")).then(handle),

  devedores: (): Promise<{
    total_devedores: number;
    qtd_clientes: number;
    items: Array<{
      client_id: string | null;
      client_name: string;
      cheques_qtd: number;
      cheques_valor: number;
      emp_qtd: number;
      emp_valor: number;
      total: number;
    }>;
  }> => afetch(url("/devedores")).then(handle),

  // ===== Billing / IAP (Premium subscription) =====
  getPlan: (): Promise<{
    plan_status: "trial" | "active" | "expired" | "owner";
    trial_ends_at: string | null;
    plan_renews_at: string | null;
    days_left: number;
    is_active: boolean;
    preco: number;
    pix_chave: string;
    pix_nome: string;
  }> => afetch(url("/billing/plan")).then(handle),

  verifyIAP: (productId: string, purchaseToken: string): Promise<{
    status: string;
    expiry_time: string | null;
    is_active: boolean;
    source: string;
    auto_renewing: boolean;
  }> =>
    afetch(url("/iap/google/verify"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product_id: productId, purchase_token: purchaseToken }),
    }).then(handle),

  refreshIAP: (): Promise<{
    status: string;
    expiry_time: string | null;
    is_active: boolean;
    source: string;
    auto_renewing: boolean;
  }> => afetch(url("/iap/google/refresh"), { method: "POST" }).then(handle),
};
