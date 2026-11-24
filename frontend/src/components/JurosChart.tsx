// Gráfico de barras dos juros dos últimos 12 meses (cheques + empréstimos).
import { View, Text, StyleSheet } from "react-native";
import { colors, radius, space } from "@/src/lib/theme";
import { formatBRL } from "@/src/lib/format";

const CHEQUE_COLOR = "#818CF8";
const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const BAR_AREA = 140;

type Grupo = { mes: string; items: { tipo: "cheque" | "emprestimo"; valor: number }[] };

const compact = (v: number) =>
  v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1).replace(".", ",")}k` : v > 0 ? String(Math.round(v)) : "";

export function JurosChart({ meses }: { meses: Grupo[] }) {
  const now = new Date();
  const data = Array.from({ length: 12 }).map((_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const g = meses.find((m) => m.mes === key);
    let cheque = 0;
    let emp = 0;
    for (const it of g?.items || []) {
      if (it.tipo === "cheque") cheque += it.valor || 0;
      else emp += it.valor || 0;
    }
    return { key, label: MESES[d.getMonth()], cheque, emp, total: cheque + emp };
  });
  const max = Math.max(1, ...data.map((d) => d.total));
  const total12 = data.reduce((a, d) => a + d.total, 0);
  if (total12 <= 0) return null;

  return (
    <View style={s.card} testID="juros-chart">
      <View style={s.head}>
        <Text style={s.title}>ÚLTIMOS 12 MESES</Text>
        <Text style={s.total}>{formatBRL(total12)}</Text>
      </View>
      <View style={s.bars}>
        {data.map((d, i) => {
          const hC = (d.cheque / max) * BAR_AREA;
          const hE = (d.emp / max) * BAR_AREA;
          const isNow = i === 11;
          return (
            <View key={d.key} style={s.col} testID={`chart-bar-${d.key}`}>
              <Text style={s.val} numberOfLines={1}>{compact(d.total)}</Text>
              <View style={s.stack}>
                {hE > 0 && <View style={[s.seg, { height: hE, backgroundColor: colors.primary }, hC === 0 && s.topRound]} />}
                {hC > 0 && <View style={[s.seg, s.topRound, { height: hC, backgroundColor: CHEQUE_COLOR }]} />}
                {d.total === 0 && <View style={s.empty} />}
              </View>
              <Text style={[s.lbl, isNow && { color: colors.primary, fontWeight: "800" }]}>{d.label}</Text>
            </View>
          );
        })}
      </View>
      <View style={s.legend}>
        <View style={s.legItem}>
          <View style={[s.legDot, { backgroundColor: CHEQUE_COLOR }]} />
          <Text style={s.legText}>Cheques</Text>
        </View>
        <View style={s.legItem}>
          <View style={[s.legDot, { backgroundColor: colors.primary }]} />
          <Text style={s.legText}>Empréstimos</Text>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.md, marginBottom: space.md },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: space.sm },
  title: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1, fontWeight: "700" },
  total: { color: colors.primary, fontFamily: "monospace", fontSize: 14, fontWeight: "700" },
  bars: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", height: BAR_AREA + 40 },
  col: { flex: 1, alignItems: "center", justifyContent: "flex-end" },
  val: { color: colors.textSecondary, fontSize: 10, marginBottom: 3 },
  stack: { width: "62%", justifyContent: "flex-end", flexDirection: "column-reverse" },
  seg: { width: "100%" },
  topRound: { borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  empty: { width: "100%", height: 2, backgroundColor: colors.border, borderRadius: 1 },
  lbl: { color: colors.textTertiary, fontSize: 11, marginTop: 6 },
  legend: { flexDirection: "row", gap: space.lg, justifyContent: "center", marginTop: space.sm },
  legItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legDot: { width: 10, height: 10, borderRadius: 5 },
  legText: { color: colors.textSecondary, fontSize: 12 },
});
