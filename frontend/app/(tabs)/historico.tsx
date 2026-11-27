import { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  SectionList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  TextInput,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { api } from "@/src/lib/api";
import { formatBRL, isoToBrDate } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

type DividaItem = {
  type: "cheque" | "emprestimo";
  id: string;
  op_id?: string;
  idx?: number;
  client_name: string;
  valor: number;
  juros: number;
  juros_atraso?: number;
  juros_hoje?: number;
  valor_hoje?: number;
  valor_com_juros?: number;
  dias_atraso?: number;
  vencimento: string;
  dias_para_vencer: number;
  vencido: boolean;
  label: string;
  observacao?: string;
};

type Categoria = "todos" | "hoje" | "atrasado" | "semana" | "avencer";
const categoriaDe = (it: DividaItem): Exclude<Categoria, "todos"> =>
  it.vencido
    ? "atrasado"
    : it.dias_para_vencer === 0
    ? "hoje"
    : it.dias_para_vencer <= 7
    ? "semana"
    : "avencer";
const CATS: { key: Exclude<Categoria, "todos">; label: string; color: string }[] = [
  { key: "hoje", label: "Vence hoje", color: colors.warning },
  { key: "atrasado", label: "Atrasado", color: colors.danger },
  { key: "semana", label: "7 dias", color: colors.yellow },
  { key: "avencer", label: "A vencer", color: colors.primary },
];

export default function Historico() {
  const router = useRouter();
  const params = useLocalSearchParams<{ q?: string }>();
  const [data, setData] = useState<{
    total_aberto: number;
    total_vencido: number;
    total_juros_hoje?: number;
    total_hoje?: number;
    qtd: number;
    items: DividaItem[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<Categoria>("todos");

  // Pré-popula a busca quando navega via ?q=Nome (ex.: vindo da tela Devedores)
  useEffect(() => {
    if (params?.q && typeof params.q === "string") setQuery(params.q);
  }, [params?.q]);

  const itemsBusca = useMemo(() => {
    if (!data?.items) return [];
    const q = query.trim().toLowerCase();
    if (!q) return data.items;
    return data.items.filter((it) =>
      (it.client_name || "").toLowerCase().includes(q) ||
      (it.observacao || "").toLowerCase().includes(q),
    );
  }, [data, query]);

  // Totais por categoria (soma do valor de hoje de todos os contratos da categoria)
  const cats = useMemo(() => {
    const acc: Record<Exclude<Categoria, "todos">, { qtd: number; total: number }> = {
      hoje: { qtd: 0, total: 0 },
      atrasado: { qtd: 0, total: 0 },
      semana: { qtd: 0, total: 0 },
      avencer: { qtd: 0, total: 0 },
    };
    for (const it of itemsBusca) {
      const c = acc[categoriaDe(it)];
      c.qtd += 1;
      c.total += it.valor_hoje ?? it.valor ?? 0;
    }
    return acc;
  }, [itemsBusca]);

  const itemsFiltrados = useMemo(
    () => (cat === "todos" ? itemsBusca : itemsBusca.filter((it) => categoriaDe(it) === cat)),
    [itemsBusca, cat],
  );
  // Contratos separados por categoria: Vence hoje → Atrasado → A vencer
  const secoes = useMemo(
    () =>
      CATS.map((c) => ({ ...c, data: itemsFiltrados.filter((it) => categoriaDe(it) === c.key) })).filter(
        (s) => s.data.length > 0,
      ),
    [itemsFiltrados],
  );

  const load = useCallback(async () => {
    try {
      const d = await api.dividas();
      setData(d);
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
        <Text style={styles.title}>Histórico de Dívidas</Text>
        <Text style={styles.subtitle}>
          {data?.qtd ?? 0} em aberto · ordenado por vencimento
        </Text>
      </View>

      <View style={styles.catRow}>
        {CATS.map((c) => {
          const on = cat === c.key;
          return (
            <TouchableOpacity
              key={c.key}
              style={[styles.catCard, { borderColor: on ? c.color : colors.border }, on && { backgroundColor: c.color + "1A" }]}
              onPress={() => setCat(on ? "todos" : c.key)}
              testID={`cat-${c.key}`}
            >
              <Text style={[styles.catLabel, { color: c.color }]} numberOfLines={1}>{c.label}</Text>
              <Text style={styles.catQtd}>{cats[c.key].qtd} contrato(s)</Text>
              <Text style={[styles.catTotal, { color: c.color }]} numberOfLines={1} adjustsFontSizeToFit testID={`cat-total-${c.key}`}>
                {formatBRL(cats[c.key].total)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={styles.hojeBox}>
        <Text style={styles.summaryLabel}>
          {cat === "todos" ? "Total a receber hoje · com juros e atraso" : `${CATS.find((c) => c.key === cat)?.label} · toque de novo para ver todos`}
        </Text>
        <Text style={[styles.summaryValue, { color: colors.primary }]} testID="total-hoje">
          {formatBRL(
            cat !== "todos"
              ? cats[cat].total
              : query.trim()
              ? Object.values(cats).reduce((a, c) => a + c.total, 0)
              : data?.total_hoje ?? 0,
          )}
        </Text>
      </View>

      {/* Barra de busca */}
      <View style={styles.searchBar}>
        <Ionicons name="search" size={18} color={colors.textTertiary} />
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Pesquisar por cliente..."
          placeholderTextColor={colors.textTertiary}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          testID="historico-search"
        />
        {query.length > 0 && (
          <TouchableOpacity onPress={() => setQuery("")} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
          </TouchableOpacity>
        )}
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <SectionList
          sections={secoes}
          keyExtractor={(it) => it.id}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
          ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
          renderSectionHeader={({ section }) => (
            <View style={[styles.secHeader, { borderLeftColor: section.color }]} testID={`sec-${section.key}`}>
              <Text style={[styles.secTitle, { color: section.color }]}>
                {section.label} · {section.data.length}
              </Text>
              <Text style={[styles.secTotal, { color: section.color }]}>{formatBRL(cats[section.key].total)}</Text>
            </View>
          )}
          SectionSeparatorComponent={() => <View style={{ height: space.sm }} />}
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
            <View style={styles.empty}>
              <Ionicons name="checkmark-circle-outline" size={48} color={colors.primary} />
              <Text style={styles.emptyText}>Nenhuma dívida em aberto</Text>
            </View>
          }
          renderItem={({ item }) => {
            const dest =
              item.type === "cheque"
                ? `/operacao/${item.op_id}`
                : `/emprestimo/${item.id}`;
            const statusColor = item.vencido
              ? colors.danger
              : item.dias_para_vencer <= 3
              ? colors.warning
              : colors.primary;
            return (
              <TouchableOpacity
                style={[styles.card, { borderColor: statusColor + "40" }]}
                onPress={() => router.push(dest)}
                testID={`divida-${item.id}`}
              >
                <View style={styles.cardTop}>
                  <View style={styles.typeBadge}>
                    <Ionicons
                      name={item.type === "cheque" ? "document-text-outline" : "cash-outline"}
                      size={12}
                      color={colors.primary}
                    />
                    <Text style={styles.typeBadgeText}>
                      {item.type === "cheque" ? "CHEQUE" : "EMPRÉSTIMO"}
                    </Text>
                  </View>
                  <View style={[styles.statusChip, { backgroundColor: statusColor + "1A", borderColor: statusColor + "40" }]}>
                    <Text style={[styles.statusText, { color: statusColor }]}>
                      {item.vencido
                        ? `VENCIDO ${-item.dias_para_vencer}d`
                        : item.dias_para_vencer === 0
                        ? "VENCE HOJE"
                        : `${item.dias_para_vencer}d`}
                    </Text>
                  </View>
                </View>
                <Text style={styles.cardClient}>{item.client_name}</Text>
                <Text style={styles.cardMeta}>
                  Venc {isoToBrDate(item.vencimento)} · {item.label}
                </Text>
                {!!item.observacao && (
                  <Text style={styles.cardObs} numberOfLines={1}>
                    {item.observacao}
                  </Text>
                )}
                <View style={styles.row}>
                  <View style={styles.col}>
                    <Text style={styles.colLabel}>Valor</Text>
                    <Text style={styles.colValue}>{formatBRL(item.valor)}</Text>
                  </View>
                  <View style={styles.col}>
                    <Text style={styles.colLabel}>Juros</Text>
                    <Text style={[styles.colValue, { color: colors.primary }]}>
                      {formatBRL(item.juros)}
                    </Text>
                  </View>
                </View>
                {item.valor_hoje != null && (
                  <View style={styles.row}>
                    <View style={styles.col}>
                      <Text style={styles.colLabel}>Valor hoje</Text>
                      <Text style={styles.colValue} testID={`valor-hoje-${item.id}`}>
                        {formatBRL(item.valor_hoje)}
                      </Text>
                    </View>
                    <View style={styles.col}>
                      <Text style={styles.colLabel}>Juros hoje</Text>
                      <Text style={[styles.colValue, { color: colors.primary }]} testID={`juros-hoje-${item.id}`}>
                        {formatBRL(item.juros_hoje)}
                      </Text>
                    </View>
                  </View>
                )}
              </TouchableOpacity>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { padding: space.lg, paddingBottom: space.sm },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: "700", letterSpacing: -0.5 },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: 4 },
  summary: {
    marginHorizontal: space.lg,
    marginBottom: space.sm,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    flexDirection: "row",
    padding: space.lg,
    alignItems: "center",
  },
  secHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderLeftWidth: 3, paddingLeft: space.sm, paddingVertical: 4, marginTop: space.sm },
  secTitle: { fontSize: 13, fontWeight: "800", letterSpacing: 0.5, textTransform: "uppercase" },
  secTotal: { fontFamily: "monospace", fontSize: 14, fontWeight: "700" },
  catRow: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginHorizontal: space.lg, marginBottom: space.sm },
  catCard: { flexBasis: "47%", flexGrow: 1, backgroundColor: colors.surface, borderWidth: 1, borderRadius: radius.lg, padding: space.sm, minHeight: 64 },
  catLabel: { fontSize: 11, fontWeight: "800", letterSpacing: 0.5, textTransform: "uppercase" },
  catQtd: { color: colors.textTertiary, fontSize: 11, marginTop: 2 },
  catTotal: { fontFamily: "monospace", fontSize: 14, fontWeight: "700", marginTop: 4 },
  summaryDivider: { width: 1, backgroundColor: colors.border, marginHorizontal: space.md, height: 30 },
  hojeBox: {
    marginHorizontal: space.lg,
    marginBottom: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    backgroundColor: colors.surface,
    borderColor: colors.primary,
    borderWidth: 1,
    borderRadius: radius.lg,
  },
  summaryLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
  summaryValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 16, fontWeight: "700", marginTop: 4 },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: space.lg,
    marginBottom: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  searchInput: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 14,
    padding: 0,
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.md,
  },
  cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 },
  typeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(16,185,129,0.12)",
    borderColor: "rgba(16,185,129,0.25)",
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  typeBadgeText: { color: colors.primary, fontSize: 9, fontWeight: "700", letterSpacing: 0.5 },
  statusChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.sm, borderWidth: 1 },
  statusText: { fontSize: 10, fontWeight: "700", letterSpacing: 0.5 },
  cardClient: { color: colors.textPrimary, fontSize: 15, fontWeight: "600" },
  cardMeta: { color: colors.textTertiary, fontSize: 11, fontFamily: "monospace", marginTop: 2 },
  cardObs: { color: colors.textSecondary, fontSize: 11, marginTop: 4 },
  row: { flexDirection: "row", marginTop: 10, gap: space.md },
  col: { flex: 1 },
  colLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
  colValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 13, fontWeight: "700", marginTop: 2 },
  empty: { alignItems: "center", marginTop: 80, gap: 8 },
  emptyText: { color: colors.textPrimary, fontSize: 14, fontWeight: "600", marginTop: 8 },
});
