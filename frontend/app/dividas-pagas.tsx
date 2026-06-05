import { useCallback, useState } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { formatBRL, isoToBrDate } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";
import { api } from "@/src/lib/api";

export default function DividasPagas() {
  const router = useRouter();
  const [data, setData] = useState<{ total: number; qtd: number; items: any[] } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.dividasPagas();
      setData(res);
    } catch (e) {
      console.warn("dividasPagas error", e);
      setData({ total: 0, qtd: 0, items: [] });
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.top}>
        <TouchableOpacity onPress={() => router.back()} style={s.iconBtn} testID="back-pagas">
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={s.title}>Dívidas Pagas</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={s.summary}>
        <Text style={s.label}>Total recebido</Text>
        <Text style={s.value}>{loading ? "—" : formatBRL(data?.total ?? 0)}</Text>
        <Text style={s.hint}>{data?.qtd ?? 0} pagamento(s)</Text>
      </View>

      {loading ? <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} /> : (
        <FlatList
          data={data?.items ?? []}
          keyExtractor={(it) => `${it.type}-${it.id}`}
          contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
          ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
          ListEmptyComponent={
            <View style={s.empty}>
              <Ionicons name="folder-open-outline" size={48} color={colors.textTertiary} />
              <Text style={s.emptyText}>Nenhuma dívida paga ainda</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={s.card} testID={`paga-${item.id}`}>
              <View style={s.row}>
                <View style={s.badge}>
                  <Ionicons name={item.type === "cheque" ? "document-text-outline" : "cash-outline"} size={12} color={colors.primary} />
                  <Text style={s.badgeText}>{item.type === "cheque" ? "CHEQUE" : "EMPRÉSTIMO"}</Text>
                </View>
                <Text style={s.data}>{isoToBrDate(item.data)}</Text>
              </View>
              <Text style={s.client}>{item.client_name}</Text>
              <Text style={s.label2}>{item.label}</Text>
              <View style={s.valRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.miniLabel}>Recebido</Text>
                  <Text style={s.miniValue}>{formatBRL(item.valor)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.miniLabel}>Juros</Text>
                  <Text style={[s.miniValue, { color: colors.primary }]}>{formatBRL(item.juros)}</Text>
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
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  summary: { marginHorizontal: space.lg, marginTop: space.sm, padding: space.lg, backgroundColor: colors.surface, borderColor: "rgba(16,185,129,0.3)", borderWidth: 1, borderRadius: radius.lg },
  label: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
  value: { color: colors.primary, fontFamily: "monospace", fontSize: 22, fontWeight: "700", marginTop: 4 },
  hint: { color: colors.textTertiary, fontSize: 11, marginTop: 4 },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.md },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 },
  badge: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "rgba(16,185,129,0.12)", borderColor: "rgba(16,185,129,0.25)", borderWidth: 1, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.sm },
  badgeText: { color: colors.primary, fontSize: 9, fontWeight: "700", letterSpacing: 0.5 },
  data: { color: colors.textTertiary, fontSize: 11, fontFamily: "monospace" },
  client: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  label2: { color: colors.textTertiary, fontSize: 11, marginTop: 2 },
  valRow: { flexDirection: "row", marginTop: 10, gap: space.md },
  miniLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
  miniValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 12, fontWeight: "700", marginTop: 2 },
  empty: { alignItems: "center", marginTop: 80, gap: 8 },
  emptyText: { color: colors.textSecondary, fontSize: 14, fontWeight: "600", marginTop: 8 },
});
