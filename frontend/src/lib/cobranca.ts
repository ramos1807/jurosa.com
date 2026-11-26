import AsyncStorage from "@react-native-async-storage/async-storage";
import { formatBRL, isoToBrDate } from "@/src/lib/format";
import { shiftVencimento } from "@/src/lib/localdb";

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

export type ItemAtraso = { titulo?: string; vencimento: string; jurosMes: number; capital?: number };

// Mensagem de JUROS EM ATRASO: uma data por mês vencido (a cada 30 dias a mais, acrescenta outra)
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
    const datas: string[] = [];
    let d = it.vencimento.slice(0, 10);
    while (diasDesde(d) > 0 && datas.length < 24) {
      datas.push(d);
      d = shiftVencimento(d, 30);
    }
    const total = Math.round(it.jurosMes * datas.length * 100) / 100;
    totalGeral += total;
    if (itens.length > 1) {
      if (i > 0) L.push("");
      L.push(`📄 *${it.titulo || `Item ${i + 1}`}*`);
    }
    L.push(`💵 *Juros do mês:* ${formatBRL(it.jurosMes)}`);
    L.push(`📅 *Vencimento:* ${isoToBrDate(it.vencimento)}`);
    L.push(`⏰ *Dias em Atraso:* ${diasDesde(it.vencimento)}`);
    L.push("📊 *JUROS EM ABERTO:*");
    for (const dt of datas) L.push(`❌ ${isoToBrDate(dt)} - Em Atraso (${diasDesde(dt)}d)`);
    L.push(`💵 *Total:* ${formatBRL(total)}`);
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
