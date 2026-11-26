import AsyncStorage from "@react-native-async-storage/async-storage";
import { formatBRL, isoToBrDate } from "@/src/lib/format";

// Dados de pagamento usados nas mensagens de cobrança (editáveis em Configurações)
const K_PIX = "jurosa.pix.v1";
export type PixConfig = { chave: string; empresa: string };
export const PIX_PADRAO: PixConfig = {
  chave: "CNPJ: 42.226.796/0001-45",
  empresa: "A J F RAMOS LTDA-EQUIPECELL",
};

export const pixStore = {
  get: async (): Promise<PixConfig> => {
    try {
      const raw = await AsyncStorage.getItem(K_PIX);
      return raw ? { ...PIX_PADRAO, ...JSON.parse(raw) } : PIX_PADRAO;
    } catch {
      return PIX_PADRAO;
    }
  },
  set: (c: PixConfig) => AsyncStorage.setItem(K_PIX, JSON.stringify(c)),
};

// Juros de 1 mês sobre um valor (taxa mensal ou diária × 30)
export const jurosDoMes = (valor: number, taxa: number, periodo: string): number =>
  Math.round((valor || 0) * ((taxa || 0) / 100) * (periodo === "mensal" ? 1 : 30) * 100) / 100;

const diasDesde = (iso: string): number => {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  return Math.round((hoje.getTime() - new Date(`${iso.slice(0, 10)}T00:00:00`).getTime()) / 86400000);
};

export const estaVencido = (iso?: string) => !!iso && diasDesde(iso) > 0;

export type ItemAtraso = {
  titulo?: string;
  vencimento: string;
  jurosMes: number;
  capital?: number;
  // Data a partir da qual os juros contam (empréstimo: data do empréstimo / último mês pago; cheque: vencimento)
  inicio?: string;
  inicioLabel?: string;
  jaPago?: number; // juros já pagos no período (abatem do total)
  pendente?: number; // juros de renovação ainda não pagos (somam no total)
};

const pad = (n: number) => String(n).padStart(2, "0");
// Soma k meses mantendo o dia (ex.: 05/08 → 05/09 → 05/10); ajusta para o último dia do mês se preciso
export const addMonths = (iso: string, k: number): string => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const tgt = new Date(y, m - 1 + k, 1);
  const last = new Date(tgt.getFullYear(), tgt.getMonth() + 1, 0).getDate();
  return `${tgt.getFullYear()}-${pad(tgt.getMonth() + 1)}-${pad(Math.min(d, last))}`;
};
const hojeISO = () => {
  const t = new Date();
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
};

// Juros acumulados de `inicio` até hoje: cada mês completo = jurosMes; dias que sobram = proporcional (jurosMes/30 × dias)
export const jurosAteHoje = (inicio: string, jurosMes: number) => {
  const ini = inicio.slice(0, 10);
  const meses: string[] = [];
  for (let k = 1; k <= 120; k++) {
    const d = addMonths(ini, k);
    if (diasDesde(d) < 0) break;
    meses.push(d);
  }
  const ultimo = meses.length ? meses[meses.length - 1] : ini;
  const resto = Math.max(0, diasDesde(ultimo));
  const proporcional = Math.round((jurosMes / 30) * resto * 100) / 100;
  const total = Math.round((jurosMes * meses.length + proporcional) * 100) / 100;
  return { inicio: ini, meses, resto, proporcional, total, dias: Math.max(0, diasDesde(ini)) };
};

// Início da contagem do empréstimo: sem renovação = data do empréstimo; renovado = 1 mês antes do vencimento atual
export const inicioEmprestimo = (e: { data_emprestimo: string; data_vencimento: string; juros_pagamentos?: any[] }) =>
  (e.juros_pagamentos || []).some((p: any) => p?.tipo === "rolagem")
    ? addMonths(e.data_vencimento, -1)
    : e.data_emprestimo;

// Mensagem de cheque(s) VENCENDO HOJE
const NUM = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
export const venceHoje = (iso?: string) => !!iso && diasDesde(iso) === 0;
export const buildVenceHojeMsg = (nome: string, valores: number[]): string => {
  const hoje = isoToBrDate(hojeISO());
  const total = Math.round(valores.reduce((a, v) => a + (v || 0), 0) * 100) / 100;
  const L: string[] = [
    `Olá ${nome}! ${valores.length > 1 ? "Cheques vencendo hoje" : "Cheque vencendo hoje"}`,
    "━━━━━━━━━━━━━━━━",
    "📅 *VENCIMENTO HOJE*",
    `💵 *Valor:* ${formatBRL(total)}`,
    `📅 *Vencimento:* Hoje (${hoje})`,
    `📊 *STATUS DA${valores.length > 1 ? "S PARCELAS" : " PARCELA"}:*`,
  ];
  valores.forEach((v, i) =>
    L.push(`${NUM[i] || `${i + 1}.`} ⏳ ${hoje} - Em Aberto${valores.length > 1 ? ` - ${formatBRL(v)}` : ""}`),
  );
  L.push("💡 *Opções de Pagamento:*");
  L.push(`✅ Valor total: ${formatBRL(total)}`);
  L.push("Evite juros e multas pagando em dia!");
  L.push("━━━━━━━━━━━━━━━━");
  return L.join("\n");
};

// Mensagem de JUROS EM ATRASO contando desde o início (data do empréstimo):
// cada mês completo (30, 60, 90 dias…) = 1 mês de juros; dias que sobram = juros proporcionais ao dia.
// comCapital = true → soma o capital e mostra o total a pagar (juros + capital)
export const buildAtrasoMsg = (
  nome: string,
  itens: ItemAtraso[],
  pix: PixConfig,
  comCapital = false,
): string => {
  const L: string[] = [`⚠️ *Atenção ${nome}*`, "━━━━━━━━━━━━━━━━", "🚨 *JUROS EM ATRASO*"];
  let totalGeral = 0;
  itens.forEach((it, i) => {
    const { inicio, meses, resto, proporcional, total: bruto } = jurosAteHoje(it.inicio || it.vencimento, it.jurosMes);
    const jaPago = it.jaPago || 0;
    const pendente = it.pendente || 0;
    const total = Math.round((Math.max(0, bruto - jaPago) + pendente) * 100) / 100;
    totalGeral += total;
    if (itens.length > 1) {
      if (i > 0) L.push("");
      L.push(`📄 *${it.titulo || `Item ${i + 1}`}*`);
    }
    L.push(`💵 *Juros do mês:* ${formatBRL(it.jurosMes)}`);
    if (it.inicio && it.inicio.slice(0, 10) !== it.vencimento.slice(0, 10))
      L.push(`📅 *${it.inicioLabel || "Data do empréstimo"}:* ${isoToBrDate(inicio)}`);
    L.push(`📅 *Vencimento:* ${isoToBrDate(it.vencimento)}`);
    L.push(`⏰ *Dias corridos:* ${diasDesde(inicio)} (desde ${isoToBrDate(inicio)})`);
    L.push("📊 *JUROS EM ABERTO:*");
    meses.forEach((dt, k) => L.push(`❌ ${isoToBrDate(dt)} - ${(k + 1) * 30} dias - ${formatBRL(it.jurosMes)}`));
    if (resto > 0)
      L.push(`⏳ ${isoToBrDate(hojeISO())} - +${resto} dias (proporcional) - ${formatBRL(proporcional)}`);
    if (jaPago > 0) L.push(`➖ Juros já pagos: ${formatBRL(jaPago)}`);
    if (pendente > 0) L.push(`➕ Juros de renovação pendentes: ${formatBRL(pendente)}`);
    L.push(`💵 *Total juros até ${isoToBrDate(hojeISO())}:* ${formatBRL(total)}`);
    if (comCapital) {
      const cap = it.capital || 0;
      L.push(`🏦 *Capital:* ${formatBRL(cap)}`);
      L.push(`✅ *Total a pagar (juros + capital):* ${formatBRL(total + cap)}`);
      totalGeral += cap;
    }
  });
  if (itens.length > 1)
    L.push("", `💰 *TOTAL GERAL${comCapital ? " (juros + capital)" : ""}:* ${formatBRL(totalGeral)}`);
  L.push("━━━━━━━━━━━━━━━━");
  L.push(`💰 Pagamento: *CHAVE PIX ${pix.chave}*`);
  if (pix.empresa) L.push(pix.empresa);
  return L.join("\n");
};
