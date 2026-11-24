// Offline-only wrapper. Delegates to localdb. Keeps same signatures as the
// previous online API so existing screens compile without refactoring.
// All loan, expense, notes, cash-flow endpoints now run locally.

import { localdb, calcularJuros } from "./localdb";

export type {
  Cheque,
  Client,
  Operacao,
  Emprestimo,
  Despesa,
  Nota,
  Movimento,
  DashboardStats,
} from "./localdb";
export { calcularJuros };

// Legacy auth helpers (no-op in offline mode)
export const setAuthToken = (_token: string | null) => {};
export const getAuthToken = () => null;

// Premium guard never fires offline
export const isPremiumRequiredError = (_e: unknown): boolean => false;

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

  // ---------------- Loans ----------------
  calcEmprestimo: (body: Parameters<typeof localdb.calcEmprestimo>[0]) =>
    localdb.calcEmprestimo(body),
  listEmprestimos: () => localdb.listEmprestimos(),
  getEmprestimo: (id: string) => localdb.getEmprestimo(id),
  createEmprestimo: (body: Parameters<typeof localdb.createEmprestimo>[0]) =>
    localdb.createEmprestimo(body),
  editEmprestimo: (
    id: string,
    body: Parameters<typeof localdb.editEmprestimo>[1],
  ) => localdb.editEmprestimo(id, body),
  deleteEmprestimo: (id: string) => localdb.deleteEmprestimo(id),
  quitarEmprestimo: (id: string) => localdb.quitarEmprestimo(id),
  reabrirEmprestimo: (id: string) => localdb.reabrirEmprestimo(id),
  amortizarEmprestimo: (id: string, valor: number) =>
    localdb.amortizarEmprestimo(id, valor),
  deleteAmortizacaoEmprestimo: (id: string, aidx: number) =>
    localdb.deleteAmortizacaoEmprestimo(id, aidx),
  receberJurosEmprestimo: (
    id: string,
    prazoExtra?: number,
    valor?: number,
  ) => localdb.receberJurosEmprestimo(id, prazoExtra, valor),
  prorrogarEmprestimo: (id: string, dias: 15 | 30, pagarAgora: boolean) =>
    localdb.prorrogarEmprestimo(id, dias, pagarAgora),
  deletePagamentoEmprestimo: (eid: string, idx: number) =>
    localdb.deletePagamentoEmprestimo(eid, idx),
  zerarJurosPendenteEmprestimo: (eid: string) =>
    localdb.zerarJurosPendenteEmprestimo(eid),

  // ---------------- Despesas ----------------
  listDespesas: () => localdb.listDespesas(),
  createDespesa: (body: Parameters<typeof localdb.createDespesa>[0]) =>
    localdb.createDespesa(body),
  updateDespesa: (
    id: string,
    body: Parameters<typeof localdb.updateDespesa>[1],
  ) => localdb.updateDespesa(id, body),
  deleteDespesa: (id: string) => localdb.deleteDespesa(id),
  pagarDespesa: (id: string) => localdb.pagarDespesa(id),

  // ---------------- Notas ----------------
  listNotas: () => localdb.listNotas(),
  createNota: (body: Parameters<typeof localdb.createNota>[0]) =>
    localdb.createNota(body),
  updateNota: (id: string, body: Parameters<typeof localdb.updateNota>[1]) =>
    localdb.updateNota(id, body),
  deleteNota: (id: string) => localdb.deleteNota(id),

  // ---------------- Movimentos ----------------
  listMovimentos: () => localdb.listMovimentos(),
  criarMovimento: (body: Parameters<typeof localdb.criarMovimento>[0]) =>
    localdb.criarMovimento(body),
  updateMovimento: (
    id: string,
    body: Parameters<typeof localdb.updateMovimento>[1],
  ) => localdb.updateMovimento(id, body),
  deleteMovimento: (id: string) => localdb.deleteMovimento(id),

  // ---------------- Reports ----------------
  dividas: () => localdb.dividas(),
  dividasPagas: () => localdb.dividasPagas(),
  devedores: () => localdb.devedores(),
  clienteHistorico: (id: string) => localdb.clienteHistorico(id),
  resumoMensal: () => localdb.resumoMensal(),
  jurosPorMes: () => localdb.jurosPorMes(),

  // ---------------- Push / IAP (disabled offline) ----------------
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
