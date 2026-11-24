import { useCallback, useState } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, RefreshControl, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/src/lib/api";
import { formatBRL } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";
import { CaixaChart } from "@/src/components/CaixaChart";

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const nomeMes = (ym: string) => {
  const [y, m] = ym.split("-");
  return `${MESES[parseInt(m, 10) - 1]} / ${y}`;
};

type Data = Awaited<ReturnType<typeof api.resumoMensal>>;

const mesDeHoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

export default function ResumoMensal() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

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
              <Text style={s.mes}>{nomeMes(item.mes)}</Text>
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
  empty: { alignItems: "center", marginTop: 40, gap: 8, paddingHorizontal: space.lg },
  emptyText: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  emptyHint: { color: colors.textTertiary, fontSize: 13, textAlign: "center" },
});
