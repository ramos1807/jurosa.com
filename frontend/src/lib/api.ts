// Offline-only wrapper. Delegates to localdb. Keeps same signatures/types as
// before so existing screens keep compiling. All loan/billing endpoints are
// stubbed out — the app now only handles check-exchange operations locally.

import { localdb, calcularJuros } from "./localdb";

export type { Cheque, Client, Operacao, DashboardStats } from "./localdb";
export { calcularJuros };

// Legacy auth-token helpers (no-op in offline mode)
export const setAuthToken = (_token: string | null) => {};
export const getAuthToken = () => null;

// Premium guard never fires offline
export const isPremiumRequiredError = (_e: unknown): boolean => false;

// Loan placeholder type (kept so emprestimo/* screens still compile while unused)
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

const notSupported = (op: string) =>
  Promise.reject(new Error(`${op} indisponível no modo offline`));

export const api = {
  // ---------------- Clients ----------------
  listClients: () => localdb.listClients(),
  createClient: (body: { nome: string; cpf?: string; telefone?: string }) =>
    localdb.createClient(body),
  updateClient: (
    id: string,
    body: { nome?: string; cpf?: string; telefone?: string },
  ) => localdb.updateClient(id, body),
  deleteClient: (id: string) => localdb.deleteClient(id),

  // ---------------- Operations (Troca de Cheques) ----------------
  calc: (body: Parameters<typeof localdb.calc>[0]) => localdb.calc(body),
  listOperations: () => localdb.listOperations(),
  getOperation: (id: string) => localdb.getOperation(id),
  createOperation: (body: Parameters<typeof localdb.createOperation>[0]) =>
    localdb.createOperation(body),
  updateOperation: (
    id: string,
    body: Parameters<typeof localdb.updateOperation>[1],
  ) => localdb.updateOperation(id, body),
  deleteOperation: (id: string) => localdb.deleteOperation(id),
  receberCheque: (opId: string, idx: number) => localdb.receberCheque(opId, idx),
  devolverCheque: (opId: string, idx: number) =>
    localdb.devolverCheque(opId, idx),

  // Advanced cheque flows
  receberJurosCheque: (opId: string, idx: number, valor?: number) =>
    localdb.receberJurosCheque(opId, idx, valor),
  prorrogarCheque: (
    opId: string,
    idx: number,
    dias: 15 | 30,
    pagarAgora: boolean,
  ) => localdb.prorrogarCheque(opId, idx, dias, pagarAgora),
  deletePagamentoCheque: (opId: string, idx: number, pidx: number) =>
    localdb.deletePagamentoCheque(opId, idx, pidx),
  amortizarCheque: (opId: string, idx: number, valor: number) =>
    localdb.amortizarCheque(opId, idx, valor),
  deleteAmortizacaoCheque: (opId: string, idx: number, aidx: number) =>
    localdb.deleteAmortizacaoCheque(opId, idx, aidx),
  quitarChequeAntecipado: (opId: string, idx: number) =>
    localdb.quitarChequeAntecipado(opId, idx),

  // ---------------- Dashboard ----------------
  dashboard: () => localdb.dashboard(),

  // ---------------- Loans (offline: feature disabled) ----------------
  calcEmprestimo: (_body: any) => notSupported("Empréstimos"),
  listEmprestimos: async (): Promise<Emprestimo[]> => [],
  getEmprestimo: (_id: string) => notSupported("Empréstimo"),
  createEmprestimo: (_body: any) => notSupported("Empréstimos"),
  quitarEmprestimo: (_id: string) => notSupported("Empréstimos"),
  reabrirEmprestimo: (_id: string) => notSupported("Empréstimos"),
  deleteEmprestimo: (_id: string) => notSupported("Empréstimos"),
  amortizarEmprestimo: (_id: string, _valor: number) =>
    notSupported("Empréstimos"),
  deleteAmortizacaoEmprestimo: (_id: string, _idx: number) =>
    notSupported("Empréstimos"),
  editEmprestimo: (_id: string, _body: any) => notSupported("Empréstimos"),
  receberJurosEmprestimo: (
    _id: string,
    _prazoExtra?: number,
    _valor?: number,
  ) => notSupported("Empréstimos"),
  prorrogarEmprestimo: (_id: string, _dias: 15 | 30, _pagarAgora: boolean) =>
    notSupported("Empréstimos"),
  deletePagamentoEmprestimo: (_eid: string, _idx: number) =>
    notSupported("Empréstimos"),
  zerarJurosPendenteEmprestimo: (_eid: string) => notSupported("Empréstimos"),

  // ---------------- Reports / Cashflow ----------------
  dividas: () => localdb.dividas(),
  dividasPagas: () => localdb.dividasPagas(),
  devedores: () => localdb.devedores(),
  jurosPorMes: () => localdb.jurosPorMes(),

  criarMovimento: (_body: any) => notSupported("Movimentos de caixa"),

  // ---------------- Push notifications / IAP (disabled) ----------------
  registerPush: async (_body: any) => ({ ok: false, reason: "offline" }),
  notifyDue: async (_user_id: string) => ({ ok: false, reason: "offline" }),

  getPlan: async () => ({
    plan_status: "owner" as const,
    trial_ends_at: null,
    plan_renews_at: null,
    days_left: 9999,
    is_active: true,
    preco: 0,
    pix_chave: "",
    pix_nome: "",
  }),
  verifyIAP: async (_productId: string, _purchaseToken: string) => ({
    status: "owner",
    expiry_time: null,
    is_active: true,
    source: "offline",
    auto_renewing: false,
  }),
  refreshIAP: async () => ({
    status: "owner",
    expiry_time: null,
    is_active: true,
    source: "offline",
    auto_renewing: false,
  }),
};
