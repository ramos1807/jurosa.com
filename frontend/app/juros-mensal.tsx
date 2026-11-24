import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  SectionList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { formatBRL, isoToBrDate } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { JurosChart } from "@/src/components/JurosChart";

type Item = {
  tipo: "cheque" | "emprestimo";
  cliente: string;
  valor: number;
  data: string;
  detalhe: string;
};

type MesGrupo = {
  mes: string;
  juros: number;
  qtd: number;
  items: Item[];
};

const MESES_NOMES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

function mesLabel(yyyymm: string): string {
  const [y, m] = yyyymm.split("-");
  const idx = parseInt(m, 10) - 1;
  if (idx < 0 || idx > 11) return yyyymm;
  return `${MESES_NOMES[idx]} de ${y}`;
}

export default function JurosMensalScreen() {
  const router = useRouter();
  const [data, setData] = useState<{ total: number; meses: MesGrupo[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.jurosPorMes();
      setData(res);
      // Expande o mês mais recente por padrão
      if (res.meses.length > 0) {
        setExpanded({ [res.meses[0].mes]: true });
      }
    } catch (e) {
      console.warn("jurosPorMes error", e);
      setData({ total: 0, meses: [] });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const sections = (data?.meses ?? []).map((g) => ({
    title: g.mes,
    juros: g.juros,
    qtd: g.qtd,
    data: expanded[g.mes] ? g.items : [],
  }));

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.top}>
        <TouchableOpacity onPress={() => router.back()} style={s.iconBtn} testID="back-juros">
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={s.title}>Juros por Mês</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={s.summary}>
        <Text style={s.summaryLabel}>TOTAL DE JUROS (CHEQUES + EMPRÉSTIMOS)</Text>
        <Text style={s.summaryValue}>{loading ? "—" : formatBRL(data?.total ?? 0)}</Text>
        <Text style={s.summaryMeta}>
          {data?.meses.length ?? 0} mês(es) com juros · salvo mês a mês
        </Text>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <SectionList
          sections={sections as any}
          keyExtractor={(it: any, i) => `${it.tipo}-${it.cliente}-${it.data}-${i}`}
          contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
          ListHeaderComponent={
            (data?.meses.length ?? 0) > 0 ? <JurosChart meses={data!.meses} /> : null
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); load(); }}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <View style={s.empty}>
              <Ionicons name="trending-up-outline" size={48} color={colors.textTertiary} />
              <Text style={s.emptyText}>Nenhum juros ainda</Text>
              <Text style={s.emptyHint}>Os juros de cheques e empréstimos feitos aparecem aqui, mês a mês</Text>
            </View>
          }
          renderSectionHeader={({ section }: any) => {
            const open = !!expanded[section.title];
            return (
              <TouchableOpacity
                style={s.section}
                onPress={() => setExpanded((e) => ({ ...e, [section.title]: !e[section.title] }))}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={open ? "chevron-down" : "chevron-forward"}
                  size={18}
                  color={colors.textSecondary}
                />
                <View style={{ flex: 1 }}>
                  <Text style={s.sectionTitle}>{mesLabel(section.title)}</Text>
                  <Text style={s.sectionMeta}>{section.qtd} lançamento(s)</Text>
                </View>
                <Text style={s.sectionValue}>{formatBRL(section.juros)}</Text>
              </TouchableOpacity>
            );
          }}
          renderItem={({ item }: any) => (
            <View style={s.itemCard}>
              <View style={[s.tipoIcon, { backgroundColor: item.tipo === "cheque" ? "rgba(99,102,241,0.12)" : "rgba(16,185,129,0.12)" }]}>
                <Ionicons
                  name={item.tipo === "cheque" ? "document-text-outline" : "cash-outline"}
                  size={14}
                  color={item.tipo === "cheque" ? "#818cf8" : colors.primary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.itemCliente}>{item.cliente}</Text>
                <Text style={s.itemDetalhe}>{item.detalhe} · {isoToBrDate(item.data)}</Text>
              </View>
              <Text style={s.itemValor}>{formatBRL(item.valor)}</Text>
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
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  summary: { marginHorizontal: space.lg, marginTop: space.sm, padding: space.lg, backgroundColor: colors.surface, borderColor: "rgba(16,185,129,0.3)", borderWidth: 1, borderRadius: radius.lg, marginBottom: space.sm },
  summaryLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
  summaryValue: { color: colors.primary, fontFamily: "monospace", fontSize: 24, fontWeight: "700", marginTop: 4 },
  summaryMeta: { color: colors.textTertiary, fontSize: 11, marginTop: 4 },
  section: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.md, marginBottom: space.sm },
  sectionTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: "700" },
  sectionMeta: { color: colors.textTertiary, fontSize: 11, marginTop: 2 },
  sectionValue: { color: colors.primary, fontFamily: "monospace", fontSize: 15, fontWeight: "700" },
  itemCard: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.inputBg, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: 10, marginBottom: 6, marginLeft: 12 },
  tipoIcon: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  itemCliente: { color: colors.textPrimary, fontSize: 13, fontWeight: "600" },
  itemDetalhe: { color: colors.textTertiary, fontSize: 11, marginTop: 2 },
  itemValor: { color: colors.primary, fontFamily: "monospace", fontSize: 13, fontWeight: "700" },
  empty: { alignItems: "center", marginTop: 80, gap: 6, paddingHorizontal: space.lg },
  emptyText: { color: colors.textPrimary, fontSize: 14, fontWeight: "700", marginTop: 8 },
  emptyHint: { color: colors.textTertiary, fontSize: 12, textAlign: "center" },
});
