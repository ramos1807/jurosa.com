import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { api, Operacao } from "@/src/lib/api";
import { formatBRL, isoToBrDate } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

export default function Historico() {
  const router = useRouter();
  const [ops, setOps] = useState<Operacao[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await api.listOperations();
      setOps(list);
    } catch (e) {
      console.warn(e);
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
      <View style={styles.header}>
        <Text style={styles.title}>Histórico</Text>
        <Text style={styles.subtitle}>{ops.length} operações</Text>
      </View>

      <FlatList
        data={ops}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
        ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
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
        ListEmptyComponent={
          !loading ? (
            <View style={styles.empty}>
              <Ionicons name="receipt-outline" size={48} color={colors.textTertiary} />
              <Text style={styles.emptyText}>Sem operações ainda</Text>
              <Text style={styles.emptyHint}>Crie uma na aba Nova</Text>
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.card}
            onPress={() => router.push(`/operacao/${item.id}`)}
            testID={`op-${item.id}`}
          >
            <View style={styles.cardTop}>
              <Text style={styles.cardClient}>
                {item.client_name || "Sem cliente"}
              </Text>
              <View
                style={[
                  styles.badge,
                  item.tipo_juros === "composto" && styles.badgeWarn,
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    item.tipo_juros === "composto" && styles.badgeWarnText,
                  ]}
                >
                  {item.tipo_juros.toUpperCase()}
                </Text>
              </View>
            </View>
            <Text style={styles.cardDate}>
              {isoToBrDate(item.data_operacao)} · {item.cheques.length} cheque(s) · {item.taxa.toFixed(2).replace(".", ",")}% {item.periodo_taxa === "mensal" ? "a.m." : "a.d."}
            </Text>
            <View style={styles.row}>
              <View style={styles.col}>
                <Text style={styles.colLabel}>Bruto</Text>
                <Text style={styles.colValue}>{formatBRL(item.total_bruto)}</Text>
              </View>
              <View style={styles.col}>
                <Text style={styles.colLabel}>Juros</Text>
                <Text style={[styles.colValue, { color: colors.danger }]}>
                  {formatBRL(item.total_juros)}
                </Text>
              </View>
              <View style={styles.col}>
                <Text style={styles.colLabel}>Líquido</Text>
                <Text style={[styles.colValue, { color: colors.primary }]}>
                  {formatBRL(item.total_liquido)}
                </Text>
              </View>
            </View>
          </TouchableOpacity>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { padding: space.lg },
  title: { color: colors.textPrimary, fontSize: 28, fontWeight: "700", letterSpacing: -0.5 },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: 4 },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardClient: { color: colors.textPrimary, fontSize: 15, fontWeight: "600" },
  badge: {
    backgroundColor: "rgba(16,185,129,0.12)",
    borderColor: "rgba(16,185,129,0.25)",
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  badgeText: { color: colors.primary, fontSize: 10, fontWeight: "700", letterSpacing: 0.5 },
  badgeWarn: { backgroundColor: "rgba(245,158,11,0.12)", borderColor: "rgba(245,158,11,0.25)" },
  badgeWarnText: { color: colors.warning },
  cardDate: {
    color: colors.textTertiary,
    fontSize: 12,
    fontFamily: "monospace",
    marginTop: 4,
    marginBottom: 12,
  },
  row: { flexDirection: "row", justifyContent: "space-between" },
  col: { flex: 1 },
  colLabel: {
    color: colors.textTertiary,
    fontSize: 10,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  colValue: {
    color: colors.textPrimary,
    fontFamily: "monospace",
    fontSize: 14,
    fontWeight: "700",
    marginTop: 2,
  },
  empty: { alignItems: "center", marginTop: 80, gap: 8 },
  emptyText: { color: colors.textSecondary, fontSize: 14, fontWeight: "600", marginTop: 8 },
  emptyHint: { color: colors.textTertiary, fontSize: 12 },
});
