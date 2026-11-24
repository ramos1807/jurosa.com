import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { formatBRL, isoToBrDate } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";
import { getAuthToken } from "@/src/lib/api";

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;
const authH = (): Record<string, string> => {
  const t = getAuthToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
};

type Mov = {
  id: string;
  tipo: "aporte" | "retirada" | "despesa";
  valor: number;
  descricao: string;
  data: string;
  created_at: string;
};

type Filter = "todos" | "aporte" | "retirada";

export default function MovimentosScreen() {
  const router = useRouter();
  const [list, setList] = useState<Mov[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Filter>("todos");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${BASE}/api/movimentos`, { headers: authH() });
      const data = (await r.json()) as Mov[];
      // Excluímos despesas dessa tela (já tem tela própria)
      setList(data.filter((m) => m.tipo !== "despesa"));
    } catch (e) {
      console.warn(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const remove = (m: Mov) => {
    const titulo = m.tipo === "aporte" ? "Excluir aporte?" : "Excluir retirada?";
    const corpo = `${formatBRL(m.valor)}${m.descricao ? ` · ${m.descricao}` : ""}\n\nO saldo será recalculado automaticamente.`;
    Alert.alert(titulo, corpo, [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Excluir",
        style: "destructive",
        onPress: async () => {
          try {
            const res = await fetch(`${BASE}/api/movimentos/${m.id}`, {
              method: "DELETE",
              headers: authH(),
            });
            if (!res.ok) {
              const t = await res.text();
              throw new Error(t || `HTTP ${res.status}`);
            }
            await load();
          } catch (e: any) {
            Alert.alert("Erro", e?.message ?? "Falha ao excluir");
          }
        },
      },
    ]);
  };

  const filtered = list.filter((m) => (filter === "todos" ? true : m.tipo === filter));
  const totalAportes = list.filter((m) => m.tipo === "aporte").reduce((s, m) => s + m.valor, 0);
  const totalRetiradas = list.filter((m) => m.tipo === "retirada").reduce((s, m) => s + m.valor, 0);

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={s.iconBtn} testID="back-movs">
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={s.topTitle}>Movimentações</Text>
        <View style={s.iconBtn} />
      </View>

      {/* Resumo */}
      <View style={s.summary}>
        <View style={[s.summaryCard, { borderColor: "rgba(16,185,129,0.4)" }]}>
          <Text style={s.summaryLabel}>APORTES</Text>
          <Text style={[s.summaryValue, { color: colors.primary }]}>{formatBRL(totalAportes)}</Text>
          <Text style={s.summaryMeta}>{list.filter((m) => m.tipo === "aporte").length} registro(s)</Text>
        </View>
        <View style={[s.summaryCard, { borderColor: "rgba(239,68,68,0.4)" }]}>
          <Text style={s.summaryLabel}>RETIRADAS</Text>
          <Text style={[s.summaryValue, { color: colors.danger }]}>{formatBRL(totalRetiradas)}</Text>
          <Text style={s.summaryMeta}>{list.filter((m) => m.tipo === "retirada").length} registro(s)</Text>
        </View>
      </View>

      {/* Filtros */}
      <View style={s.filtersRow}>
        {(["todos", "aporte", "retirada"] as Filter[]).map((f) => (
          <TouchableOpacity
            key={f}
            style={[s.filterBtn, filter === f && s.filterActive]}
            onPress={() => setFilter(f)}
          >
            <Text style={[s.filterText, filter === f && s.filterActiveText]}>
              {f === "todos" ? "Todos" : f === "aporte" ? "Aportes" : "Retiradas"}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={filtered.sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))}
          keyExtractor={(it) => it.id}
          contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
          ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); load(); }}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <View style={s.empty}>
              <Ionicons name="swap-vertical-outline" size={48} color={colors.textTertiary} />
              <Text style={s.emptyText}>Nenhuma movimentação</Text>
              <Text style={s.emptyHint}>Aportes e retiradas aparecem aqui</Text>
            </View>
          }
          renderItem={({ item }) => {
            const isAporte = item.tipo === "aporte";
            return (
              <View style={s.card}>
                <View style={[s.tipoIcon, { backgroundColor: isAporte ? "rgba(16,185,129,0.12)" : "rgba(239,68,68,0.12)" }]}>
                  <Ionicons
                    name={isAporte ? "arrow-down-circle" : "arrow-up-circle"}
                    size={22}
                    color={isAporte ? colors.primary : colors.danger}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.cardDesc}>{item.descricao || (isAporte ? "Aporte" : "Retirada")}</Text>
                  <Text style={s.cardMeta}>{isoToBrDate(item.data || item.created_at)}</Text>
                </View>
                <View style={{ alignItems: "flex-end", gap: 6 }}>
                  <Text style={[s.cardValor, { color: isAporte ? colors.primary : colors.danger }]}>
                    {isAporte ? "+" : "−"}{formatBRL(item.valor)}
                  </Text>
                  <TouchableOpacity onPress={() => remove(item)} style={s.delBtn} testID={`mov-del-${item.id}`}>
                    <Ionicons name="trash-outline" size={14} color={colors.danger} />
                    <Text style={s.delText}>Excluir</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.md, paddingVertical: space.sm },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  topTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: "700" },
  summary: { flexDirection: "row", gap: 10, paddingHorizontal: space.lg, marginBottom: space.sm },
  summaryCard: { flex: 1, backgroundColor: colors.surface, borderWidth: 1, borderRadius: radius.lg, padding: space.md },
  summaryLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, fontWeight: "700" },
  summaryValue: { fontFamily: "monospace", fontSize: 18, fontWeight: "700", marginTop: 4 },
  summaryMeta: { color: colors.textTertiary, fontSize: 10, marginTop: 2 },
  filtersRow: { flexDirection: "row", gap: 8, paddingHorizontal: space.lg, marginBottom: space.sm },
  filterBtn: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  filterActive: { backgroundColor: "rgba(16,185,129,0.15)", borderColor: colors.primary },
  filterText: { color: colors.textSecondary, fontSize: 12, fontWeight: "600" },
  filterActiveText: { color: colors.primary },
  card: { flexDirection: "row", gap: 12, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.md, alignItems: "center" },
  tipoIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  cardDesc: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  cardMeta: { color: colors.textTertiary, fontSize: 11, marginTop: 2, fontFamily: "monospace" },
  cardValor: { fontFamily: "monospace", fontSize: 14, fontWeight: "700" },
  delBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill, borderColor: "rgba(239,68,68,0.3)", borderWidth: 1 },
  delText: { color: colors.danger, fontSize: 10, fontWeight: "700" },
  empty: { alignItems: "center", marginTop: 80, gap: 6 },
  emptyText: { color: colors.textPrimary, fontSize: 14, fontWeight: "700", marginTop: 8 },
  emptyHint: { color: colors.textTertiary, fontSize: 12 },
});
