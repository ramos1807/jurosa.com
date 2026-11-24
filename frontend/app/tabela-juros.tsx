import { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { api, DashboardStats } from "@/src/lib/api";
import { formatBRL } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

// Taxas de referência usadas no Brasil pra troca de cheque / empréstimo
const TAXAS_PADRAO = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 18, 20];

export default function TabelaJuros() {
  const router = useRouter();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // Calculadora rápida
  const [valorText, setValorText] = useState("10000");

  const load = useCallback(async () => {
    try {
      const d = await api.dashboard();
      setStats(d);
    } catch {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const valorBase = useMemo(() => {
    const n = parseFloat(valorText.replace(/[^\d.,]/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  }, [valorText]);

  if (loading) {
    return (
      <SafeAreaView style={s.safe}>
        <ActivityIndicator color={colors.primary} style={{ marginTop: 60 }} />
      </SafeAreaView>
    );
  }

  const totalCheques = stats?.cheques_juros ?? 0;
  const totalEmprestimos = stats?.emprestimos_juros ?? 0;
  const totalConsolidado = stats?.juros_total_consolidado ?? totalCheques + totalEmprestimos;
  const recebido = stats?.juros_recebido_consolidado ?? 0;
  const aReceber = stats?.juros_a_receber_consolidado ?? 0;

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={s.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={s.topTitle}>Juros Consolidados</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); load(); }}
            tintColor={colors.primary}
          />
        }
      >
        {/* Resumo dos juros somados */}
        <View style={s.hero}>
          <Text style={s.heroLabel}>TOTAL JUROS (CHEQUES + EMPRÉSTIMOS)</Text>
          <Text style={s.heroValue}>{formatBRL(totalConsolidado)}</Text>
          <View style={{ flexDirection: "row", gap: 12, marginTop: 12 }}>
            <View style={s.miniCard}>
              <Text style={s.miniLabel}>CHEQUES</Text>
              <Text style={s.miniVal}>{formatBRL(totalCheques)}</Text>
            </View>
            <View style={s.miniCard}>
              <Text style={s.miniLabel}>EMPRÉSTIMOS</Text>
              <Text style={s.miniVal}>{formatBRL(totalEmprestimos)}</Text>
            </View>
          </View>
        </View>

        {/* Recebido vs A receber */}
        <View style={s.card}>
          <Text style={s.section}>STATUS DOS JUROS</Text>
          <View style={s.row}>
            <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={s.rowLabel}>Já recebidos</Text>
              <Text style={s.rowMeta}>Juros que entraram no caixa</Text>
            </View>
            <Text style={[s.rowValue, { color: colors.primary }]}>{formatBRL(recebido)}</Text>
          </View>
          <View style={s.divider} />
          <View style={s.row}>
            <Ionicons name="time-outline" size={20} color={colors.warning} />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={s.rowLabel}>A receber</Text>
              <Text style={s.rowMeta}>Juros ainda pendentes</Text>
            </View>
            <Text style={[s.rowValue, { color: colors.warning }]}>{formatBRL(aReceber)}</Text>
          </View>
        </View>

      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: space.md, paddingVertical: space.sm },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  topTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: "700" },
  hero: {
    backgroundColor: colors.surface,
    borderColor: "rgba(16,185,129,0.3)",
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    marginBottom: space.md,
  },
  heroLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1.5, fontWeight: "700" },
  heroValue: { color: colors.primary, fontFamily: "monospace", fontSize: 26, fontWeight: "800", marginTop: 4 },
  miniCard: { flex: 1, backgroundColor: colors.bg, borderRadius: radius.md, padding: 10, borderColor: colors.border, borderWidth: 1 },
  miniLabel: { color: colors.textTertiary, fontSize: 9, fontWeight: "700", letterSpacing: 1 },
  miniVal: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 14, fontWeight: "700", marginTop: 2 },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md },
  section: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1.5, fontWeight: "700", marginBottom: 8 },
  cardHint: { color: colors.textSecondary, fontSize: 12, lineHeight: 17, marginBottom: 10 },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 8 },
  rowLabel: { color: colors.textPrimary, fontSize: 13, fontWeight: "600" },
  rowMeta: { color: colors.textTertiary, fontSize: 11 },
  rowValue: { fontFamily: "monospace", fontSize: 14, fontWeight: "700" },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: 4 },
  calcBox: {
    backgroundColor: colors.bg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 12,
  },
  calcLabel: { color: colors.textSecondary, fontSize: 12, marginBottom: 4 },
  calcInput: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: colors.textPrimary,
    fontSize: 14,
  },
  calcHint: { color: colors.textTertiary, fontSize: 11, marginTop: 4 },
  tHead: { borderTopColor: colors.border, borderTopWidth: 1, backgroundColor: colors.bg },
  tHeadText: { color: colors.textTertiary, fontSize: 10, fontWeight: "700", letterSpacing: 0.8, textTransform: "uppercase" },
  tRow: { flexDirection: "row", paddingVertical: 9, borderBottomColor: colors.border, borderBottomWidth: 1 },
  tCell: { fontFamily: "monospace", fontSize: 13, color: colors.textPrimary, paddingHorizontal: 4 },
  tipBox: { flexDirection: "row", gap: 10, backgroundColor: "rgba(245,158,11,0.08)", borderColor: "rgba(245,158,11,0.3)", borderWidth: 1, borderRadius: radius.md, padding: 12 },
  tipText: { color: colors.textSecondary, fontSize: 12, lineHeight: 18, flex: 1 },
});
