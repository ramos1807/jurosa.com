import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  ImageBackground,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { api, DashboardStats } from "@/src/lib/api";
import { formatBRL } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

export default function Dashboard() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const s = await api.dashboard();
      setStats(s);
    } catch (e) {
      console.warn("dashboard load", e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const liquido = stats?.liquido_empresa ?? 0;
  const liquidoColor = liquido >= 0 ? colors.primary : colors.danger;

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
            tintColor={colors.primary}
          />
        }
        testID="dashboard-scroll"
      >
        <ImageBackground
          source={{
            uri: "https://images.unsplash.com/photo-1707430393809-784967fe6fee?crop=entropy&cs=srgb&fm=jpg&q=85&w=1200",
          }}
          imageStyle={styles.heroImage}
          style={styles.hero}
        >
          <View style={styles.heroOverlay} />
          <Text style={styles.heroEyebrow}>JUROS · POSIÇÃO DA EMPRESA</Text>
          <Text style={styles.heroTitle}>Painel</Text>

          <View style={{ height: space.xl }} />

          <Text style={styles.heroLabel}>Capital emprestado (líquido)</Text>
          <Text style={styles.heroValue} testID="dash-capital">
            {loading ? "—" : formatBRL(stats?.capital_emprestado ?? 0)}
          </Text>

          <View style={styles.heroRow}>
            <View>
              <Text style={styles.heroSmallLabel}>Saldo a receber</Text>
              <Text style={styles.heroSmallValue} testID="dash-saldo">
                {loading ? "—" : formatBRL(stats?.saldo_a_receber ?? 0)}
              </Text>
            </View>
            <View style={styles.heroChip}>
              <Ionicons name="trending-up" size={14} color={colors.primary} />
              <Text style={styles.heroChipText}>
                {loading ? "—" : `${stats?.mes_operacoes ?? 0} ops/mês`}
              </Text>
            </View>
          </View>
        </ImageBackground>

        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 32 }} />
        ) : (
          <>
            {/* Resultado líquido da empresa */}
            <View style={[styles.netCard, { borderColor: liquidoColor + "55" }]}>
              <Text style={styles.netLabel}>RESULTADO LÍQUIDO</Text>
              <Text style={[styles.netValue, { color: liquidoColor }]} testID="dash-liquido-empresa">
                {formatBRL(liquido)}
              </Text>
              <Text style={styles.netHint}>Juros recebidos − Despesas</Text>

              <View style={styles.netDivider} />

              <View style={styles.netGrid}>
                <NetCell label="Juros recebidos" value={formatBRL(stats?.juros_total ?? 0)} accent />
                <NetCell label="Juros a receber" value={formatBRL(stats?.juros_a_receber ?? 0)} warning />
                <NetCell label="Despesas" value={formatBRL(stats?.despesas_total ?? 0)} danger />
              </View>
            </View>

            {/* Cheques */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <View style={styles.iconCircle}>
                  <Ionicons name="document-text-outline" size={16} color={colors.primary} />
                </View>
                <Text style={styles.sectionTitle}>Troca de Cheques</Text>
                <Text style={styles.sectionCount}>{stats?.cheques_qtd ?? 0}</Text>
              </View>
              <View style={styles.kvGrid}>
                <KV label="Operado (face)" value={formatBRL(stats?.cheques_operado ?? 0)} />
                <KV label="Pago líquido" value={formatBRL(stats?.cheques_liquido ?? 0)} />
                <KV label="Juros recebidos" value={formatBRL(stats?.cheques_juros ?? 0)} accent />
              </View>
            </View>

            {/* Empréstimos */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <View style={styles.iconCircle}>
                  <Ionicons name="cash-outline" size={16} color={colors.primary} />
                </View>
                <Text style={styles.sectionTitle}>Empréstimos</Text>
                <Text style={styles.sectionCount}>
                  {stats?.emprestimos_abertos ?? 0}/{stats?.emprestimos_qtd ?? 0}
                </Text>
              </View>
              <View style={styles.kvGrid}>
                <KV label="Principal emprestado" value={formatBRL(stats?.emprestimos_principal ?? 0)} />
                <KV label="Juros previstos" value={formatBRL(stats?.emprestimos_juros ?? 0)} accent />
                <KV label="Em aberto" value={`${stats?.emprestimos_abertos ?? 0}`} />
              </View>
            </View>

            {/* Mês */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <View style={styles.iconCircle}>
                  <Ionicons name="calendar-outline" size={16} color={colors.primary} />
                </View>
                <Text style={styles.sectionTitle}>Mês corrente</Text>
              </View>
              <View style={styles.kvGrid}>
                <KV label="Volume" value={formatBRL(stats?.mes_volume ?? 0)} />
                <KV label="Juros" value={formatBRL(stats?.mes_juros ?? 0)} accent />
                <KV label="Operações" value={`${stats?.mes_operacoes ?? 0}`} />
                <KV label="Clientes" value={`${stats?.total_clientes ?? 0}`} />
              </View>
            </View>

            <Text style={styles.hint}>
              Puxe para baixo para atualizar.
            </Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function NetCell({
  label,
  value,
  accent,
  danger,
  warning,
}: {
  label: string;
  value: string;
  accent?: boolean;
  danger?: boolean;
  warning?: boolean;
}) {
  const c = accent
    ? colors.primary
    : danger
    ? colors.danger
    : warning
    ? colors.warning
    : colors.textPrimary;
  return (
    <View style={styles.netCell}>
      <Text style={styles.netCellLabel}>{label}</Text>
      <Text style={[styles.netCellValue, { color: c }]}>{value}</Text>
    </View>
  );
}

function KV({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <View style={styles.kv}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={[styles.kvValue, accent && { color: colors.primary }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { paddingBottom: 32 },
  hero: {
    margin: space.lg,
    padding: space.xxl,
    borderRadius: radius.xl,
    overflow: "hidden",
    minHeight: 220,
  },
  heroImage: { borderRadius: radius.xl, opacity: 0.35 },
  heroOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(9,9,11,0.7)",
    borderRadius: radius.xl,
  },
  heroEyebrow: {
    color: colors.primary,
    fontSize: 11,
    letterSpacing: 2,
    fontWeight: "700",
    marginBottom: 6,
  },
  heroTitle: { color: colors.textPrimary, fontSize: 30, fontWeight: "700", letterSpacing: -0.5 },
  heroLabel: {
    color: colors.textTertiary,
    fontSize: 11,
    letterSpacing: 1.5,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  heroValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 30, fontWeight: "700" },
  heroRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    marginTop: space.lg,
  },
  heroSmallLabel: {
    color: colors.textTertiary,
    fontSize: 10,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  heroSmallValue: {
    color: colors.textPrimary,
    fontFamily: "monospace",
    fontSize: 15,
    fontWeight: "700",
    marginTop: 2,
  },
  heroChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(16,185,129,0.12)",
    borderColor: "rgba(16,185,129,0.3)",
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  heroChipText: { color: colors.primary, fontSize: 11, fontWeight: "700" },

  netCard: {
    marginHorizontal: space.lg,
    padding: space.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderRadius: radius.xl,
  },
  netLabel: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1.5, fontWeight: "700" },
  netValue: { fontFamily: "monospace", fontSize: 34, fontWeight: "700", marginTop: 6 },
  netHint: { color: colors.textTertiary, fontSize: 11, marginTop: 4 },
  netDivider: { height: 1, backgroundColor: colors.border, marginVertical: space.lg },
  netGrid: { flexDirection: "row", gap: space.sm },
  netCell: {
    flex: 1,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    padding: space.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  netCellLabel: { color: colors.textTertiary, fontSize: 9, letterSpacing: 0.8, textTransform: "uppercase" },
  netCellValue: { fontFamily: "monospace", fontSize: 14, fontWeight: "700", marginTop: 4 },

  sectionCard: {
    margin: space.lg,
    marginTop: 0,
    padding: space.lg,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: space.md,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(16,185,129,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  sectionTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: "700", flex: 1 },
  sectionCount: {
    color: colors.textTertiary,
    fontFamily: "monospace",
    fontSize: 12,
    fontWeight: "700",
  },
  kvGrid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  kv: {
    flexBasis: "47%",
    flexGrow: 1,
    backgroundColor: colors.inputBg,
    borderRadius: radius.md,
    padding: space.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  kvLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 0.8, textTransform: "uppercase" },
  kvValue: {
    color: colors.textPrimary,
    fontFamily: "monospace",
    fontSize: 15,
    fontWeight: "700",
    marginTop: 4,
  },
  hint: {
    color: colors.textTertiary,
    fontSize: 12,
    textAlign: "center",
    paddingHorizontal: space.xl,
  },
});
