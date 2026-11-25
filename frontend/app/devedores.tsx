import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Linking,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { api } from "@/src/lib/api";
import { formatBRL } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

type Item = {
  client_id: string | null;
  client_name: string;
  telefone?: string;
  cheques_qtd: number;
  cheques_valor: number;
  emp_qtd: number;
  emp_valor: number;
  total: number;
};

export default function Devedores() {
  const router = useRouter();
  const [data, setData] = useState<{ total_devedores: number; qtd_clientes: number; items: Item[] } | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.devedores();
      setData(r);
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

  const cobrarWhatsapp = async (it: Item) => {
    const tel = (it.telefone || "").replace(/\D/g, "");
    if (!tel) {
      Alert.alert(
        "Sem telefone",
        "Esse cliente não tem telefone cadastrado. Adicione na aba Clientes.",
      );
      return;
    }
    const full = tel.length <= 11 ? `55${tel}` : tel;
    const partes: string[] = [];
    partes.push("*GR*");
    partes.push("");
    partes.push(`Olá ${it.client_name}, segue lembrete do seu saldo em aberto:`);
    partes.push("");
    partes.push(`Total em aberto (com juros até hoje): ${formatBRL(it.total)}`);
    if (it.cheques_qtd) partes.push(`Cheques: ${it.cheques_qtd}`);
    if (it.emp_qtd) partes.push(`Empréstimos: ${it.emp_qtd}`);
    partes.push("");
    partes.push("—");
    partes.push(
      '_"Consagre ao Senhor tudo o que você faz, e os seus planos serão bem-sucedidos."_',
    );
    const msg = encodeURIComponent(partes.join("\n"));
    const url = `https://wa.me/${full}?text=${msg}`;
    try {
      const ok = await Linking.canOpenURL(url);
      if (!ok) throw new Error("WhatsApp não instalado");
      await Linking.openURL(url);
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Não foi possível abrir o WhatsApp.");
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn} testID="devedores-back">
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>Devedores</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.summary}>
        <View>
          <Text style={styles.summaryLabel}>Total a receber hoje (com juros)</Text>
          <Text style={styles.summaryValue} testID="devedores-total">
            {loading ? "—" : formatBRL(data?.total_devedores ?? 0)}
          </Text>
        </View>
        <View style={styles.qtdChip}>
          <Ionicons name="people" size={14} color={colors.primary} />
          <Text style={styles.qtdChipText}>{data?.qtd_clientes ?? 0}</Text>
        </View>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={data?.items ?? []}
          keyExtractor={(it, i) => `${it.client_id ?? it.client_name}-${i}`}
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
            <View style={styles.empty}>
              <Ionicons name="checkmark-circle-outline" size={48} color={colors.primary} />
              <Text style={styles.emptyText}>Nenhum devedor</Text>
              <Text style={styles.emptyHint}>Todas as posições estão quitadas</Text>
            </View>
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.card}
              activeOpacity={0.8}
              onPress={() => router.push({ pathname: "/(tabs)/historico", params: { q: item.client_name } } as any)}
              testID={`devedor-${item.client_id ?? item.client_name}`}
            >
              <View style={styles.cardHeader}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{(item.client_name || "?").charAt(0).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardName} numberOfLines={1}>
                    {item.client_name}
                  </Text>
                  <Text style={styles.cardMeta}>
                    {item.cheques_qtd + item.emp_qtd} pendência(s) · toque para ver dívidas
                  </Text>
                </View>
                <View style={styles.totalBox}>
                  <Text style={styles.totalLabel}>Total c/ juros</Text>
                  <Text style={styles.totalValue}>{formatBRL(item.total)}</Text>
                </View>
              </View>

              <View style={styles.breakdown}>
                <View style={styles.breakdownCol}>
                  <View style={styles.breakdownHead}>
                    <Ionicons name="document-text-outline" size={12} color={colors.textSecondary} />
                    <Text style={styles.breakdownLabel}>Cheques</Text>
                    <Text style={styles.breakdownQtd}>{item.cheques_qtd}</Text>
                  </View>
                  <Text style={styles.breakdownValue}>{formatBRL(item.cheques_valor)}</Text>
                </View>
                <View style={styles.breakdownDivider} />
                <View style={styles.breakdownCol}>
                  <View style={styles.breakdownHead}>
                    <Ionicons name="cash-outline" size={12} color={colors.textSecondary} />
                    <Text style={styles.breakdownLabel}>Empréstimo</Text>
                    <Text style={styles.breakdownQtd}>{item.emp_qtd}</Text>
                  </View>
                  <Text style={styles.breakdownValue}>{formatBRL(item.emp_valor)}</Text>
                </View>
              </View>

              <TouchableOpacity
                style={styles.whatsBtn}
                onPress={() => cobrarWhatsapp(item)}
                testID={`whats-${item.client_id ?? item.client_name}`}
              >
                <Ionicons name="logo-whatsapp" size={16} color="#0a0a0a" />
                <Text style={styles.whatsBtnText}>Cobrar via WhatsApp</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  topTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  summary: {
    marginHorizontal: space.lg,
    marginTop: space.sm,
    backgroundColor: colors.surface,
    borderColor: "rgba(245,158,11,0.3)",
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  summaryLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
  summaryValue: { color: colors.warning, fontFamily: "monospace", fontSize: 18, fontWeight: "700", marginTop: 4 },
  qtdChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: "rgba(16,185,129,0.12)",
    borderColor: "rgba(16,185,129,0.25)",
    borderWidth: 1,
  },
  qtdChipText: { color: colors.primary, fontSize: 12, fontWeight: "700" },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.md,
  },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(245,158,11,0.12)",
    borderColor: "rgba(245,158,11,0.25)",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: colors.warning, fontSize: 14, fontWeight: "700" },
  cardName: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  cardMeta: { color: colors.textTertiary, fontSize: 11, marginTop: 2 },
  totalBox: { alignItems: "flex-end" },
  totalLabel: { color: colors.textTertiary, fontSize: 9, letterSpacing: 0.8, textTransform: "uppercase" },
  totalValue: { color: colors.warning, fontFamily: "monospace", fontSize: 13, fontWeight: "700", marginTop: 2 },
  breakdown: {
    flexDirection: "row",
    marginTop: space.md,
    paddingTop: space.md,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  breakdownCol: { flex: 1 },
  breakdownDivider: { width: 1, backgroundColor: colors.border, marginHorizontal: space.md },
  breakdownHead: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 4 },
  breakdownLabel: { color: colors.textSecondary, fontSize: 11, flex: 1 },
  breakdownQtd: {
    color: colors.textTertiary,
    fontFamily: "monospace",
    fontSize: 11,
    fontWeight: "700",
  },
  breakdownValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 11, fontWeight: "700" },
  whatsBtn: {
    marginTop: space.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: "#25D366",
  },
  whatsBtnText: { color: "#0a0a0a", fontSize: 13, fontWeight: "700" },
  empty: { alignItems: "center", marginTop: 80, gap: 8 },
  emptyText: { color: colors.textPrimary, fontSize: 15, fontWeight: "700", marginTop: 8 },
  emptyHint: { color: colors.textTertiary, fontSize: 12 },
});
