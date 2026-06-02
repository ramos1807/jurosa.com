// Thin API wrapper for the Troca de Cheques backend.

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;

const url = (path: string) => `${BASE}/api${path}`;

const handle = async (res: Response) => {
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json();
};

export type Cheque = {
  numero?: string;
  banco?: string;
  valor: number;
  vencimento: string; // YYYY-MM-DD
  dias?: number;
  juros?: number;
  liquido?: number;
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
  observacoes?: string;
  total_bruto: number;
  total_juros: number;
  total_liquido: number;
  dias_medio: number;
  created_at: string;
};

export const api = {
  // calc preview
  calc: (body: {
    cheques: Cheque[];
    tipo_juros: "simples" | "composto";
    taxa: number;
    periodo_taxa: "mensal" | "diaria";
    data_operacao?: string;
  }) =>
    fetch(url("/calc"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle),

  // clients
  listClients: (): Promise<Client[]> => fetch(url("/clients")).then(handle),
  createClient: (body: { nome: string; cpf?: string; telefone?: string }) =>
    fetch(url("/clients"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle),
  deleteClient: (id: string) =>
    fetch(url(`/clients/${id}`), { method: "DELETE" }).then(handle),

  // operations
  listOperations: (): Promise<Operacao[]> => fetch(url("/operations")).then(handle),
  getOperation: (id: string): Promise<Operacao> =>
    fetch(url(`/operations/${id}`)).then(handle),
  createOperation: (body: {
    client_id?: string | null;
    client_name?: string;
    cheques: Cheque[];
    tipo_juros: "simples" | "composto";
    taxa: number;
    periodo_taxa: "mensal" | "diaria";
    data_operacao?: string;
    observacoes?: string;
  }): Promise<Operacao> =>
    fetch(url("/operations"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle),
  deleteOperation: (id: string) =>
    fetch(url(`/operations/${id}`), { method: "DELETE" }).then(handle),

  // dashboard
  dashboard: (): Promise<{
    total_operado: number;
    total_juros: number;
    total_liquido: number;
    total_operacoes: number;
    total_clientes: number;
    mes_total: number;
    mes_juros: number;
    mes_operacoes: number;
  }> => fetch(url("/dashboard")).then(handle),
};
