import { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Share,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { api, Operacao } from "@/src/lib/api";
import { formatBRL, isoToBrDate } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

export default function OperacaoDetalhe() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [op, setOp] = useState<Operacao | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    api
      .getOperation(id)
      .then(setOp)
      .catch((e) => Alert.alert("Erro", e?.message ?? "Falha"))
      .finally(() => setLoading(false));
  }, [id]);

  const buildReceipt = (o: Operacao): string => {
    const lines: string[] = [];
    lines.push("=== RECIBO DE OPERAÇÃO ===");
    lines.push(`Cliente: ${o.client_name || "—"}`);
    lines.push(`Data: ${isoToBrDate(o.data_operacao)}`);
    lines.push(
      `Juros: ${o.tipo_juros} · Taxa: ${o.taxa.toFixed(2).replace(".", ",")}% ${o.periodo_taxa === "mensal" ? "a.m." : "a.d."}`,
    );
    lines.push("");
    lines.push("CHEQUES:");
    o.cheques.forEach((c, i) => {
      lines.push(
        `  ${i + 1}. ${c.numero || "-"} ${c.banco ? `(${c.banco})` : ""} | Venc ${isoToBrDate(c.vencimento)} | ${c.dias}d | ${formatBRL(c.valor)} - ${formatBRL(c.juros || 0)} = ${formatBRL(c.liquido || 0)}`,
      );
    });
    lines.push("");
    lines.push(`Bruto:    ${formatBRL(o.total_bruto)}`);
    lines.push(`Juros:    ${formatBRL(o.total_juros)}`);
    lines.push(`Líquido:  ${formatBRL(o.total_liquido)}`);
    if (o.observacoes) {
      lines.push("");
      lines.push(`Obs: ${o.observacoes}`);
    }
    return lines.join("\n");
  };

  const onShare = async () => {
    if (!op) return;
    try {
      await Share.share({ message: buildReceipt(op) });
    } catch (e) {
      console.warn(e);
    }
  };

  const onDelete = () => {
    if (!op) return;
    Alert.alert("Excluir operação?", "Esta ação não pode ser desfeita.", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Excluir",
        style: "destructive",
        onPress: async () => {
          try {
            await api.deleteOperation(op.id);
            router.back();
          } catch (e: any) {
            Alert.alert("Erro", e?.message ?? "Falha");
          }
        },
      },
    ]);
  };

  const toggleCheque = async (idx: number, recebido?: boolean) => {
    if (!op) return;
    try {
      const next = recebido
        ? await api.devolverCheque(op.id, idx)
        : await api.receberCheque(op.id, idx);
      setOp(next);
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    }
  };

  const receberJuros = (idx: number) => {
    if (!op) return;
    Alert.alert(
      "Receber só os juros",
      "Vai marcar os juros atuais como recebidos e zerar a contagem. O cheque continua em aberto pelo valor de face.",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Receber juros",
          onPress: async () => {
            try {
              const next = await api.receberJurosCheque(op.id, idx);
              setOp(next);
            } catch (e: any) {
              Alert.alert("Erro", e?.message ?? "Falha");
            }
          },
        },
      ],
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator color={colors.primary} style={{ marginTop: 60 }} />
      </SafeAreaView>
    );
  }
  if (!op) {
    return (
      <SafeAreaView style={styles.safe}>
        <Text style={{ color: colors.textSecondary, padding: 24 }}>Não encontrado</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn} testID="btn-back">
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>Recibo</Text>
        <TouchableOpacity onPress={onShare} style={styles.iconBtn} testID="btn-share">
          <Ionicons name="share-outline" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}>
        <View style={styles.heroCard}>
          <Text style={styles.heroEyebrow}>TOTAL LÍQUIDO</Text>
          <Text style={styles.heroValue} testID="detail-liquido">
            {formatBRL(op.total_liquido)}
          </Text>
          <View style={styles.heroRow}>
            <View>
              <Text style={styles.heroLabel}>Bruto</Text>
              <Text style={styles.heroSmall}>{formatBRL(op.total_bruto)}</Text>
            </View>
            <View>
              <Text style={styles.heroLabel}>Juros</Text>
              <Text style={[styles.heroSmall, { color: colors.danger }]}>
                {formatBRL(op.total_juros)}
              </Text>
            </View>
            <View>
              <Text style={styles.heroLabel}>Dias médios</Text>
              <Text style={styles.heroSmall}>{op.dias_medio}</Text>
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.section}>DADOS DA OPERAÇÃO</Text>
          <Row label="Cliente" value={op.client_name || "—"} />
          <Row label="Data" value={isoToBrDate(op.data_operacao)} mono />
          <Row label="Tipo de juros" value={op.tipo_juros === "simples" ? "Simples" : "Composto"} />
          <Row
            label="Taxa"
            value={`${op.taxa.toFixed(2).replace(".", ",")}% ${op.periodo_taxa === "mensal" ? "a.m." : "a.d."}`}
            mono
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.section}>CHEQUES</Text>
          {op.cheques.map((c, i) => (
            <View key={i} style={styles.chequeRow} testID={`detail-cheque-${i}`}>
              <View style={[styles.chequeIndex, c.recebido && { backgroundColor: "rgba(16,185,129,0.25)" }]}>
                {c.recebido ? (
                  <Ionicons name="checkmark" size={14} color={colors.primary} />
                ) : (
                  <Text style={styles.chequeIndexText}>{i + 1}</Text>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.chequeTitleRow}>
                  <Text style={styles.chequeTitle}>
                    {c.numero || "-"}
                    {c.banco ? ` · ${c.banco}` : ""}
                  </Text>
                  {c.recebido && (
                    <View style={styles.recebidoBadge}>
                      <Text style={styles.recebidoBadgeText}>RECEBIDO</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.chequeMeta}>
                  Venc {isoToBrDate(c.vencimento)} · {c.dias ?? 0} dias
                  {c.recebido && c.data_recebimento ? ` · Em ${isoToBrDate(c.data_recebimento)}` : ""}
                </Text>
                <View style={styles.chequeValues}>
                  <Text style={styles.chequeValor}>{formatBRL(c.valor)}</Text>
                  <Text style={styles.chequeJuros}>− {formatBRL(c.juros || 0)}</Text>
                  <Text style={styles.chequeLiquido}>= {formatBRL(c.liquido || 0)}</Text>
                </View>
                <TouchableOpacity
                  style={[styles.toggleChequeBtn, c.recebido && styles.toggleChequeBtnActive]}
                  onPress={() => toggleCheque(i, c.recebido)}
                  testID={`toggle-cheque-${i}`}
                >
                  <Ionicons
                    name={c.recebido ? "refresh" : "checkmark-circle"}
                    size={14}
                    color={c.recebido ? colors.textSecondary : colors.primary}
                  />
                  <Text
                    style={[
                      styles.toggleChequeText,
                      c.recebido && { color: colors.textSecondary },
                    ]}
                  >
                    {c.recebido ? "Marcar como aberto" : "Marcar como recebido"}
                  </Text>
                </TouchableOpacity>
                {!c.recebido && (
                  <TouchableOpacity
                    style={styles.recJurosBtn}
                    onPress={() => receberJuros(i)}
                    testID={`receber-juros-${i}`}
                  >
                    <Ionicons name="trending-up" size={14} color={colors.warning} />
                    <Text style={styles.recJurosText}>Receber só os juros</Text>
                  </TouchableOpacity>
                )}
                {(c.juros_pago || 0) > 0 && (
                  <Text style={styles.jurosPagoLabel}>
                    Juros já pagos: {formatBRL(c.juros_pago || 0)}
                  </Text>
                )}
              </View>
            </View>
          ))}
        </View>

        {!!op.observacoes && (
          <View style={styles.card}>
            <Text style={styles.section}>OBSERVAÇÕES</Text>
            <Text style={styles.obs}>{op.observacoes}</Text>
          </View>
        )}

        <TouchableOpacity style={styles.deleteBtn} onPress={onDelete} testID="btn-delete">
          <Ionicons name="trash-outline" size={16} color={colors.danger} />
          <Text style={styles.deleteText}>Excluir operação</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <View style={styles.rowKV}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, mono && { fontFamily: "monospace" }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  topTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  heroCard: {
    backgroundColor: colors.surface,
    borderColor: "rgba(16,185,129,0.3)",
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: space.xl,
    marginBottom: space.md,
  },
  heroEyebrow: {
    color: colors.textTertiary,
    fontSize: 11,
    letterSpacing: 1.5,
    fontWeight: "700",
  },
  heroValue: {
    color: colors.primary,
    fontFamily: "monospace",
    fontSize: 34,
    fontWeight: "700",
    marginTop: 6,
  },
  heroRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: space.lg,
    paddingTop: space.lg,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  heroLabel: {
    color: colors.textTertiary,
    fontSize: 10,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  heroSmall: {
    color: colors.textPrimary,
    fontFamily: "monospace",
    fontSize: 14,
    fontWeight: "700",
    marginTop: 2,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    marginBottom: space.md,
  },
  section: {
    color: colors.textTertiary,
    fontSize: 11,
    letterSpacing: 1.5,
    fontWeight: "700",
    marginBottom: space.md,
  },
  rowKV: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  rowLabel: { color: colors.textSecondary, fontSize: 13 },
  rowValue: { color: colors.textPrimary, fontSize: 13, fontWeight: "600" },
  chequeRow: { flexDirection: "row", gap: 12, paddingVertical: 10 },
  chequeTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  recebidoBadge: {
    backgroundColor: "rgba(16,185,129,0.12)",
    borderColor: "rgba(16,185,129,0.3)",
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  recebidoBadgeText: { color: colors.primary, fontSize: 9, fontWeight: "700", letterSpacing: 0.5 },
  toggleChequeBtn: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: "rgba(16,185,129,0.10)",
    borderColor: "rgba(16,185,129,0.3)",
    borderWidth: 1,
    borderRadius: radius.pill,
  },
  toggleChequeBtnActive: {
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
  },
  toggleChequeText: { color: colors.primary, fontSize: 11, fontWeight: "700" },
  recJurosBtn: {
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: "rgba(245,158,11,0.10)",
    borderColor: "rgba(245,158,11,0.3)",
    borderWidth: 1,
    borderRadius: radius.pill,
  },
  recJurosText: { color: colors.warning, fontSize: 11, fontWeight: "700" },
  jurosPagoLabel: { color: colors.textTertiary, fontSize: 10, marginTop: 4, fontStyle: "italic" },
  chequeIndex: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(16,185,129,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  chequeIndexText: { color: colors.primary, fontSize: 12, fontWeight: "700" },
  chequeTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: "600" },
  chequeMeta: { color: colors.textTertiary, fontSize: 11, fontFamily: "monospace", marginTop: 2 },
  chequeValues: { flexDirection: "row", gap: 10, marginTop: 6, flexWrap: "wrap" },
  chequeValor: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 13, fontWeight: "600" },
  chequeJuros: { color: colors.danger, fontFamily: "monospace", fontSize: 13 },
  chequeLiquido: { color: colors.primary, fontFamily: "monospace", fontSize: 13, fontWeight: "700" },
  obs: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  deleteBtn: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    paddingVertical: 14,
    marginTop: space.md,
  },
  deleteText: { color: colors.danger, fontSize: 13, fontWeight: "600" },
});
