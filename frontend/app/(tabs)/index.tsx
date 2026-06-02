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

import { api } from "@/src/lib/api";
import { formatBRL } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

type Stats = {
  total_operado: number;
  total_juros: number;
  total_liquido: number;
  total_operacoes: number;
  total_clientes: number;
  mes_total: number;
  mes_juros: number;
  mes_operacoes: number;
};

export default function Dashboard() {
  const [stats, setStats] = useState<Stats | null>(null);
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
          <Text style={styles.heroEyebrow}>JUROS · TROCA DE CHEQUES</Text>
          <Text style={styles.heroTitle}>Painel</Text>
          <Text style={styles.heroSubtitle}>Resumo das suas operações</Text>

          <View style={styles.heroValueRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroValueLabel}>Operado neste mês</Text>
              <Text style={styles.heroValue} testID="dash-mes-total">
                {loading ? "—" : formatBRL(stats?.mes_total ?? 0)}
              </Text>
            </View>
            <View style={styles.heroChip}>
              <Ionicons name="trending-up" size={14} color={colors.primary} />
              <Text style={styles.heroChipText}>
                {loading ? "—" : `${stats?.mes_operacoes ?? 0} ops`}
              </Text>
            </View>
          </View>
        </ImageBackground>

        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 32 }} />
        ) : (
          <>
            <View style={styles.grid}>
              <StatCard
                label="Total operado"
                value={formatBRL(stats?.total_operado ?? 0)}
                icon="cash-outline"
                testID="dash-total-operado"
              />
              <StatCard
                label="Juros recebidos"
                value={formatBRL(stats?.total_juros ?? 0)}
                icon="trending-up-outline"
                accent
                testID="dash-total-juros"
              />
              <StatCard
                label="Líquido pago"
                value={formatBRL(stats?.total_liquido ?? 0)}
                icon="wallet-outline"
                testID="dash-total-liquido"
              />
              <StatCard
                label="Operações"
                value={String(stats?.total_operacoes ?? 0)}
                icon="document-text-outline"
                testID="dash-total-ops"
              />
            </View>

            <View style={styles.bigCard}>
              <Text style={styles.bigCardLabel}>JUROS DO MÊS</Text>
              <Text style={styles.bigCardValue} testID="dash-mes-juros">
                {formatBRL(stats?.mes_juros ?? 0)}
              </Text>
              <View style={styles.divider} />
              <View style={styles.row}>
                <View>
                  <Text style={styles.smallLabel}>Clientes</Text>
                  <Text style={styles.smallValue}>{stats?.total_clientes ?? 0}</Text>
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  <Text style={styles.smallLabel}>Operações no mês</Text>
                  <Text style={styles.smallValue}>{stats?.mes_operacoes ?? 0}</Text>
                </View>
              </View>
            </View>

            <Text style={styles.hint}>
              Puxe para baixo para atualizar. Toque em <Text style={{ color: colors.primary }}>Nova</Text> para iniciar uma operação.
            </Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function StatCard({
  label,
  value,
  icon,
  accent,
  testID,
}: {
  label: string;
  value: string;
  icon: keyof typeof Ionicons.glyphMap;
  accent?: boolean;
  testID?: string;
}) {
  return (
    <View style={[styles.card, accent && styles.cardAccent]} testID={testID}>
      <View style={[styles.iconBox, accent && styles.iconBoxAccent]}>
        <Ionicons name={icon} size={16} color={accent ? colors.primary : colors.textSecondary} />
      </View>
      <Text style={styles.cardLabel}>{label}</Text>
      <Text style={[styles.cardValue, accent && { color: colors.primary }]}>{value}</Text>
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
    minHeight: 180,
    justifyContent: "flex-end",
  },
  heroImage: { borderRadius: radius.xl, opacity: 0.4 },
  heroOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(9,9,11,0.65)",
    borderRadius: radius.xl,
  },
  heroEyebrow: {
    color: colors.primary,
    fontSize: 11,
    letterSpacing: 2,
    fontWeight: "700",
    marginBottom: 6,
  },
  heroTitle: {
    color: colors.textPrimary,
    fontSize: 32,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  heroSubtitle: { color: colors.textSecondary, fontSize: 14, marginTop: 4 },
  heroValueRow: {
    marginTop: space.xl,
    flexDirection: "row",
    alignItems: "flex-end",
  },
  heroValueLabel: {
    color: colors.textTertiary,
    fontSize: 11,
    letterSpacing: 1.5,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  heroValue: {
    color: colors.textPrimary,
    fontSize: 28,
    fontFamily: "monospace",
    fontWeight: "600",
  },
  heroChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(16,185,129,0.12)",
    borderColor: "rgba(16,185,129,0.3)",
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    gap: 4,
  },
  heroChipText: { color: colors.primary, fontSize: 12, fontWeight: "700" },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: space.lg,
    gap: space.md,
  },
  card: {
    width: "47.5%",
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  cardAccent: { borderColor: "rgba(16,185,129,0.25)" },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  iconBoxAccent: { backgroundColor: "rgba(16,185,129,0.12)" },
  cardLabel: {
    color: colors.textTertiary,
    fontSize: 11,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    marginBottom: 6,
  },
  cardValue: {
    color: colors.textPrimary,
    fontFamily: "monospace",
    fontSize: 18,
    fontWeight: "600",
  },
  bigCard: {
    margin: space.lg,
    padding: space.xl,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.xl,
  },
  bigCardLabel: {
    color: colors.textTertiary,
    fontSize: 11,
    letterSpacing: 1.5,
    fontWeight: "700",
  },
  bigCardValue: {
    color: colors.primary,
    fontFamily: "monospace",
    fontSize: 32,
    fontWeight: "700",
    marginTop: 8,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: space.lg,
  },
  row: { flexDirection: "row", justifyContent: "space-between" },
  smallLabel: {
    color: colors.textTertiary,
    fontSize: 11,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  smallValue: {
    color: colors.textPrimary,
    fontFamily: "monospace",
    fontSize: 18,
    fontWeight: "600",
    marginTop: 4,
  },
  hint: {
    color: colors.textTertiary,
    fontSize: 12,
    textAlign: "center",
    paddingHorizontal: space.xl,
    marginTop: space.md,
  },
});
