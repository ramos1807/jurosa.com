// Gráfico de barras do caixa: juros recebidos x despesas, últimos 12 meses.
import { View, Text, StyleSheet } from "react-native";
import { colors, radius, space } from "@/src/lib/theme";
import { formatBRL } from "@/src/lib/format";

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const BAR_AREA = 140;

type Mes = { mes: string; juros_recebidos: number; despesas: number };

export function CaixaChart({ meses }: { meses: Mes[] }) {
  const now = new Date();
  const data = Array.from({ length: 12 }).map((_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const m = meses.find((x) => x.mes === key);
    return { key, label: MESES[d.getMonth()], juros: m?.juros_recebidos ?? 0, desp: m?.despesas ?? 0 };
  });
  const max = Math.max(1, ...data.map((d) => Math.max(d.juros, d.desp)));
  const totJ = data.reduce((a, d) => a + d.juros, 0);
  const totD = data.reduce((a, d) => a + d.desp, 0);
  if (totJ <= 0 && totD <= 0) return null;

  return (
    <View style={s.card} testID="caixa-chart">
      <Text style={s.title}>ÚLTIMOS 12 MESES</Text>
      <View style={s.totRow}>
        <Text style={[s.tot, { color: colors.success }]}>+ {formatBRL(totJ)}</Text>
        <Text style={[s.tot, { color: colors.danger }]}>− {formatBRL(totD)}</Text>
        <Text style={[s.tot, { color: totJ - totD >= 0 ? colors.primary : colors.danger }]}>= {formatBRL(totJ - totD)}</Text>
      </View>
      <View style={s.bars}>
        {data.map((d, i) => (
          <View key={d.key} style={s.col} testID={`caixa-bar-${d.key}`}>
            <View style={s.pair}>
              <View style={[s.bar, { height: Math.max(d.juros > 0 ? 2 : 0, (d.juros / max) * BAR_AREA), backgroundColor: colors.success }]} />
              <View style={[s.bar, { height: Math.max(d.desp > 0 ? 2 : 0, (d.desp / max) * BAR_AREA), backgroundColor: colors.danger }]} />
            </View>
            {d.juros === 0 && d.desp === 0 && <View style={s.empty} />}
            <Text style={[s.lbl, i === 11 && { color: colors.primary, fontWeight: "800" }]}>{d.label}</Text>
          </View>
        ))}
      </View>
      <View style={s.legend}>
        <View style={s.legItem}>
          <View style={[s.dot, { backgroundColor: colors.success }]} />
          <Text style={s.legText}>Juros recebidos</Text>
        </View>
        <View style={s.legItem}>
          <View style={[s.dot, { backgroundColor: colors.danger }]} />
          <Text style={s.legText}>Despesas</Text>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.md, marginBottom: space.sm },
  title: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1, fontWeight: "700" },
  totRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 6, marginBottom: space.sm },
  tot: { fontFamily: "monospace", fontSize: 13, fontWeight: "700" },
  bars: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", height: BAR_AREA + 24 },
  col: { flex: 1, alignItems: "center", justifyContent: "flex-end" },
  pair: { flexDirection: "row", alignItems: "flex-end", gap: 2 },
  bar: { width: 8, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  empty: { width: 18, height: 2, backgroundColor: colors.border, borderRadius: 1 },
  lbl: { color: colors.textTertiary, fontSize: 11, marginTop: 6 },
  legend: { flexDirection: "row", gap: space.lg, justifyContent: "center", marginTop: space.sm },
  legItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legText: { color: colors.textSecondary, fontSize: 12 },
});
