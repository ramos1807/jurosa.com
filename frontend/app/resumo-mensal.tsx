import { useCallback, useState } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, RefreshControl, ActivityIndicator, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/src/lib/api";
import { colors, radius, space } from "@/src/lib/theme";
import { CaixaChart } from "@/src/components/CaixaChart";
import { formatBRL, isoToBrDate } from "@/src/lib/format";
import { sharePdf } from "@/src/lib/pdfShare";
import { RECEIPT_LOGO } from "@/src/lib/receiptLogo";

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const nomeMes = (ym: string) => {
  const [y, m] = ym.split("-");
  return `${MESES[parseInt(m, 10) - 1]} / ${y}`;
};

type Data = Awaited<ReturnType<typeof api.resumoMensal>>;
type MesRow = Data["meses"][number];

// Relatório do mês em PDF: totais + lista de juros recebidos e de despesas pagas.
function buildRelatorioMesHTML(m: MesRow): string {
  const rows = (itens: MesRow["itens_juros"], cor: string) =>
    itens
      .map((i) => `<tr><td>${isoToBrDate(i.data)}</td><td>${i.nome}</td><td>${i.detalhe || ""}</td><td class="v" style="color:${cor}">${formatBRL(i.valor)}</td></tr>`)
      .join("");
  const tabela = (titulo: string, itens: MesRow["itens_juros"], cor: string, total: number, cols: [string, string]) =>
    `<h2>${titulo} (${itens.length})</h2>` +
    (itens.length
      ? `<table><thead><tr><th>Data</th><th>${cols[0]}</th><th>${cols[1]}</th><th class="v">Valor</th></tr></thead><tbody>${rows(itens, cor)}</tbody>
         <tfoot><tr><td colspan="3">Total</td><td class="v" style="color:${cor}">${formatBRL(total)}</td></tr></tfoot></table>`
      : `<p class="none">Nada neste mês</p>`);
  const d = new Date();
  const emitido = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  const corRes = m.resultado >= 0 ? "#059669" : "#DC2626";
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8" /><title>Relatório ${nomeMes(m.mes)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #0f172a; padding: 32px; }
  .brand { text-align: center; }
  .brand .logo { width: 100px; height: 100px; border-radius: 14px; display: block; margin: 0 auto; }
  .brand h1 { font-size: 20px; margin: 10px 0 2px; }
  .brand p { color: #64748b; margin: 0 0 20px; font-size: 12px; }
  .boxes { display: flex; gap: 10px; margin-bottom: 18px; }
  .box { flex: 1; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; }
  .box .l { font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: .5px; }
  .box .n { font-size: 19px; font-weight: 700; font-family: ui-monospace, Menlo, monospace; margin-top: 4px; }
  h2 { font-size: 13px; letter-spacing: 1px; color: #334155; margin: 18px 0 8px; text-transform: uppercase; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: left; padding: 7px 6px; border-bottom: 1px solid #e2e8f0; }
  th { background: #F1F5F9; color: #334155; font-size: 10px; text-transform: uppercase; }
  td.v, th.v { text-align: right; font-family: ui-monospace, Menlo, monospace; }
  tfoot td { font-weight: 700; border-top: 2px solid #cbd5e1; }
  .none { color: #64748b; font-size: 13px; }
  .foot { margin-top: 26px; color: #64748b; text-align: center; font-size: 12px; }
</style></head><body>
  <div class="brand">
    <img class="logo" src="${RECEIPT_LOGO}" alt="GR" />
    <h1>Relatório de ${nomeMes(m.mes)}</h1>
    <p>Emitido em ${emitido}</p>
  </div>
  <div class="boxes">
    <div class="box"><div class="l">Juros recebidos</div><div class="n" style="color:#059669">${formatBRL(m.juros_recebidos)}</div></div>
    <div class="box"><div class="l">Despesas</div><div class="n" style="color:#DC2626">${formatBRL(m.despesas)}</div></div>
    <div class="box"><div class="l">Resultado</div><div class="n" style="color:${corRes}">${formatBRL(m.resultado)}</div></div>
  </div>
  ${tabela("Juros recebidos", m.itens_juros, "#059669", m.juros_recebidos, ["Cliente", "Origem"])}
  ${tabela("Despesas pagas", m.itens_despesas, "#DC2626", m.despesas, ["Descrição", "Categoria"])}
  <p class="foot">GR · Relatório mensal</p>
</body></html>`;
}

const mesDeHoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

export default function ResumoMensal() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pdfMes, setPdfMes] = useState<string | null>(null);

  const onPdf = async (m: MesRow) => {
    setPdfMes(m.mes);
    try {
      await sharePdf(buildRelatorioMesHTML(m), `Relatório de ${nomeMes(m.mes)}`);
    } catch (e: any) {
      Alert.alert("Erro ao gerar PDF", e?.message ?? "Falha");
    } finally {
      setPdfMes(null);
    }
  };

  const load = useCallback(async () => {
    try {
      setData(await api.resumoMensal());
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.top}>
        <TouchableOpacity onPress={() => router.back()} style={s.iconBtn} testID="rm-back">
          <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={s.title}>Juros e despesas por mês</Text>
        <View style={{ width: 44 }} />
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={data?.meses ?? []}
          keyExtractor={(m) => m.mes}
          contentContainerStyle={{ padding: space.lg, paddingBottom: 80, gap: space.sm }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={colors.primary} />}
          ListHeaderComponent={
            <View>
            <CaixaChart meses={data?.meses ?? []} />
            <View style={s.summary}>
              <Text style={s.eyebrow}>TOTAL GERAL</Text>
              <View style={s.row}>
                <View style={{ flex: 1 }}>
                  <Text style={s.lbl}>Juros recebidos</Text>
                  <Text style={[s.val, { color: colors.success }]} testID="rm-total-juros">{formatBRL(data?.total_juros ?? 0)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.lbl}>Despesas</Text>
                  <Text style={[s.val, { color: colors.danger }]} testID="rm-total-despesas">{formatBRL(data?.total_despesas ?? 0)}</Text>
                </View>
              </View>
              <Text style={s.lbl}>Resultado: <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>{formatBRL(data?.total_resultado ?? 0)}</Text></Text>
            </View>
            </View>
          }
          ListEmptyComponent={
            <View style={s.empty}>
              <Ionicons name="calendar-outline" size={40} color={colors.textTertiary} />
              <Text style={s.emptyText}>Nada registrado ainda</Text>
              <Text style={s.emptyHint}>Juros recebidos e despesas pagas aparecem aqui, separados mês a mês</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={[s.card, item.mes === mesDeHoje() && s.cardNow]} testID={`rm-mes-${item.mes}`}>
              <View style={s.mesRow}>
                <Text style={s.mes}>{nomeMes(item.mes)}</Text>
                <TouchableOpacity
                  style={s.pdfBtn}
                  onPress={() => onPdf(item)}
                  disabled={pdfMes === item.mes}
                  testID={`rm-pdf-${item.mes}`}
                >
                  {pdfMes === item.mes ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <>
                      <Ionicons name="document-text-outline" size={16} color={colors.primary} />
                      <Text style={s.pdfBtnText}>PDF</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
              <View style={s.row}>
                <View style={{ flex: 1 }}>
                  <Text style={s.lbl} numberOfLines={1}>✓ Juros</Text>
                  <Text style={[s.valSm, { color: colors.success }]}>{formatBRL(item.juros_recebidos)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.lbl}>− Despesas</Text>
                  <Text style={[s.valSm, { color: colors.danger }]}>{formatBRL(item.despesas)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.lbl}>= Resultado</Text>
                  <Text style={[s.valSm, { color: item.resultado >= 0 ? colors.primary : colors.danger }]}>{formatBRL(item.resultado)}</Text>
                </View>
              </View>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.md, paddingVertical: space.sm },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: "700" },
  summary: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.lg, gap: 8, marginBottom: space.sm },
  eyebrow: { color: colors.textTertiary, fontSize: 12, letterSpacing: 1.5, fontWeight: "700" },
  row: { flexDirection: "row", gap: 10 },
  lbl: { color: colors.textSecondary, fontSize: 13 },
  val: { fontFamily: "monospace", fontSize: 20, fontWeight: "800", marginTop: 4 },
  valSm: { fontFamily: "monospace", fontSize: 15, fontWeight: "700", marginTop: 4 },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: space.md, gap: 8 },
  cardNow: { borderColor: colors.primary },
  mes: { color: colors.textPrimary, fontSize: 16, fontWeight: "800" },
  mesRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  pdfBtn: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 36, minWidth: 64, justifyContent: "center", paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.primary },
  pdfBtnText: { color: colors.primary, fontSize: 13, fontWeight: "700" },
  empty: { alignItems: "center", marginTop: 40, gap: 8, paddingHorizontal: space.lg },
  emptyText: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  emptyHint: { color: colors.textTertiary, fontSize: 13, textAlign: "center" },
});
