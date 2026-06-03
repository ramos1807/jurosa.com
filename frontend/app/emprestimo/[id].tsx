import { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Share,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { api, Emprestimo } from "@/src/lib/api";
import { formatBRL, isoToBrDate } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

export default function EmprestimoDetalhe() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [emp, setEmp] = useState<Emprestimo | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);

  useEffect(() => {
    if (!id) return;
    api
      .getEmprestimo(id)
      .then(setEmp)
      .catch((e) => Alert.alert("Erro", e?.message ?? "Falha"))
      .finally(() => setLoading(false));
  }, [id]);

  const buildRecibo = (e: Emprestimo) =>
    [
      "=== RECIBO DE EMPRÉSTIMO ===",
      `Cliente: ${e.client_name || "—"}`,
      `Data do empréstimo: ${isoToBrDate(e.data_emprestimo)}`,
      `Vencimento: ${isoToBrDate(e.data_vencimento)} (${e.prazo_dias} dias)`,
      `Tipo: ${e.tipo_juros} · ${e.taxa.toFixed(2).replace(".", ",")}% ${e.periodo_taxa === "mensal" ? "a.m." : "a.d."}`,
      "",
      `Valor sem juros: ${formatBRL(e.valor_principal)}`,
      `Juros: ${formatBRL(e.juros_total)}`,
      `Valor com juros (a receber): ${formatBRL(e.valor_total)}`,
      e.despesa ? `Despesa: ${formatBRL(e.despesa)}` : "",
      "",
      `Status: ${e.status.toUpperCase()}`,
      e.observacoes ? `Obs: ${e.observacoes}` : "",
    ]
      .filter(Boolean)
      .join("\n");

  const onShare = async () => {
    if (!emp) return;
    try {
      await Share.share({ message: buildRecibo(emp) });
    } catch (e) {
      console.warn(e);
    }
  };

  const onToggleStatus = async () => {
    if (!emp) return;
    setActing(true);
    try {
      const next = emp.status === "aberto" ? await api.quitarEmprestimo(emp.id) : await api.reabrirEmprestimo(emp.id);
      setEmp(next);
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally {
      setActing(false);
    }
  };

  const onReceberJuros = () => {
    if (!emp) return;
    Alert.alert(
      "Receber só os juros (rolagem)",
      `Vai receber R$ ${emp.juros_total.toFixed(2).replace(".", ",")} agora. O principal (${formatBRL(emp.valor_principal)}) continua em aberto e novos juros vão ser calculados por mais ${emp.prazo_dias} dias.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Receber juros",
          onPress: async () => {
            setActing(true);
            try {
              const next = await api.receberJurosEmprestimo(emp.id);
              setEmp(next);
            } catch (e: any) {
              Alert.alert("Erro", e?.message ?? "Falha");
            } finally {
              setActing(false);
            }
          },
        },
      ],
    );
  };

  const onDelete = () => {
    if (!emp) return;
    Alert.alert("Excluir empréstimo?", "Esta ação não pode ser desfeita.", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Excluir",
        style: "destructive",
        onPress: async () => {
          try {
            await api.deleteEmprestimo(emp.id);
            router.back();
          } catch (e: any) {
            Alert.alert("Erro", e?.message ?? "Falha");
          }
        },
      },
    ]);
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator color={colors.primary} style={{ marginTop: 60 }} />
      </SafeAreaView>
    );
  }
  if (!emp) {
    return (
      <SafeAreaView style={styles.safe}>
        <Text style={{ color: colors.textSecondary, padding: 24 }}>Não encontrado</Text>
      </SafeAreaView>
    );
  }

  const isOpen = emp.status === "aberto";

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn} testID="btn-back-emp">
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>Empréstimo</Text>
        <View style={{ flexDirection: "row" }}>
          <TouchableOpacity onPress={() => Alert.alert("Editar empréstimo", "Em breve! Por enquanto use 'Receber só os juros' para rolar, ou exclua e crie outro.")} style={styles.iconBtn} testID="btn-edit-emp">
            <Ionicons name="create-outline" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={onShare} style={styles.iconBtn} testID="btn-share-emp">
            <Ionicons name="share-outline" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 140 }}>
        <View style={[styles.heroCard, { borderColor: isOpen ? "rgba(245,158,11,0.4)" : "rgba(16,185,129,0.4)" }]}>
          <View style={styles.statusRow}>
            <Text style={styles.heroEyebrow}>VALOR A RECEBER</Text>
            <View
              style={[
                styles.badge,
                isOpen ? { backgroundColor: "rgba(245,158,11,0.12)" } : { backgroundColor: "rgba(16,185,129,0.12)" },
              ]}
            >
              <Text style={[styles.badgeText, { color: isOpen ? colors.warning : colors.primary }]}>
                {emp.status.toUpperCase()}
              </Text>
            </View>
          </View>
          <Text style={[styles.heroValue, { color: isOpen ? colors.warning : colors.primary }]} testID="emp-total">
            {formatBRL(emp.valor_total)}
          </Text>
          <View style={styles.heroRow}>
            <View>
              <Text style={styles.heroLabel}>Sem juros</Text>
              <Text style={styles.heroSmall}>{formatBRL(emp.valor_principal)}</Text>
            </View>
            <View>
              <Text style={styles.heroLabel}>Juros</Text>
              <Text style={[styles.heroSmall, { color: colors.primary }]}>{formatBRL(emp.juros_total)}</Text>
            </View>
            <View>
              <Text style={styles.heroLabel}>Prazo</Text>
              <Text style={styles.heroSmall}>{emp.prazo_dias}d</Text>
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.section}>DADOS</Text>
          <Row label="Cliente" value={emp.client_name || "—"} />
          <Row label="Data do empréstimo" value={isoToBrDate(emp.data_emprestimo)} mono />
          <Row label="Vencimento" value={isoToBrDate(emp.data_vencimento)} mono />
          <Row label="Tipo de juros" value={emp.tipo_juros === "simples" ? "Simples" : "Composto"} />
          <Row label="Taxa" value={`${emp.taxa.toFixed(2).replace(".", ",")}% ${emp.periodo_taxa === "mensal" ? "a.m." : "a.d."}`} mono />
          {!!emp.despesa && <Row label="Despesa" value={formatBRL(emp.despesa)} mono />}
          {!!emp.juros_pago && (
            <Row label="Juros já recebidos" value={`${formatBRL(emp.juros_pago)}${emp.data_juros_recebido ? ` em ${isoToBrDate(emp.data_juros_recebido)}` : ""}`} />
          )}
          {emp.data_quitacao && <Row label="Quitado em" value={isoToBrDate(emp.data_quitacao)} mono />}
        </View>

        {Array.isArray((emp as any).juros_pagamentos) && (emp as any).juros_pagamentos.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.section}>HISTÓRICO DE JUROS RECEBIDOS</Text>
            {(emp as any).juros_pagamentos.map((pg: any, i: number) => (
              <View key={i} style={styles.pgRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pgValor}>{formatBRL(pg.valor)}</Text>
                  <Text style={styles.pgData}>Recebido em {isoToBrDate(pg.data)}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    Alert.alert("Apagar este recebimento?", "Vai estornar este pagamento e diminuir o juros recebido.", [
                      { text: "Cancelar", style: "cancel" },
                      {
                        text: "Apagar",
                        style: "destructive",
                        onPress: async () => {
                          try {
                            const r = await fetch(`${process.env.EXPO_PUBLIC_BACKEND_URL}/api/emprestimos/${emp.id}/pagamentos/${i}`, { method: "DELETE" });
                            if (r.ok) setEmp(await r.json());
                          } catch (e: any) { Alert.alert("Erro", e?.message ?? "Falha"); }
                        },
                      },
                    ]);
                  }}
                  testID={`del-pg-${i}`}
                >
                  <Ionicons name="trash-outline" size={18} color={colors.danger} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {!!emp.observacoes && (
          <View style={styles.card}>
            <Text style={styles.section}>OBSERVAÇÕES</Text>
            <Text style={styles.obs}>{emp.observacoes}</Text>
          </View>
        )}

        <TouchableOpacity style={styles.deleteBtn} onPress={onDelete} testID="emp-delete">
          <Ionicons name="trash-outline" size={16} color={colors.danger} />
          <Text style={styles.deleteText}>Excluir empréstimo</Text>
        </TouchableOpacity>
      </ScrollView>

      <View style={styles.footer}>
        {isOpen && (
          <TouchableOpacity
            style={styles.recJurosBtn}
            onPress={onReceberJuros}
            disabled={acting}
            testID="emp-receber-juros"
          >
            <Ionicons name="trending-up" size={16} color={colors.warning} />
            <Text style={styles.recJurosText}>Receber só os juros (rolagem)</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[
            styles.toggleBtn,
            { backgroundColor: isOpen ? colors.primary : colors.surfaceElevated },
            acting && { opacity: 0.6 },
          ]}
          disabled={acting}
          onPress={onToggleStatus}
          testID="emp-toggle"
        >
          {acting ? (
            <ActivityIndicator color={isOpen ? "#0a0a0a" : colors.textPrimary} />
          ) : (
            <>
              <Ionicons
                name={isOpen ? "checkmark-done" : "refresh"}
                size={20}
                color={isOpen ? "#0a0a0a" : colors.textPrimary}
              />
              <Text style={[styles.toggleText, { color: isOpen ? "#0a0a0a" : colors.textPrimary }]}>
                {isOpen ? "Marcar como Quitado" : "Reabrir Empréstimo"}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>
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
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: space.xl,
    marginBottom: space.md,
  },
  statusRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  heroEyebrow: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1.5, fontWeight: "700" },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.sm },
  badgeText: { fontSize: 10, fontWeight: "700", letterSpacing: 0.5 },
  heroValue: { fontFamily: "monospace", fontSize: 22, fontWeight: "700", marginTop: 8 },
  heroRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: space.lg,
    paddingTop: space.lg,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  heroLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
  heroSmall: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 14, fontWeight: "700", marginTop: 2 },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    marginBottom: space.md,
  },
  section: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1.5, fontWeight: "700", marginBottom: space.md },
  rowKV: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  rowLabel: { color: colors.textSecondary, fontSize: 13 },
  rowValue: { color: colors.textPrimary, fontSize: 13, fontWeight: "600" },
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
  pgRow: { flexDirection: "row", alignItems: "center", paddingVertical: 8, borderBottomColor: colors.border, borderBottomWidth: 1, gap: 12 },
  pgValor: { color: colors.primary, fontFamily: "monospace", fontSize: 14, fontWeight: "700" },
  pgData: { color: colors.textTertiary, fontSize: 11, fontFamily: "monospace", marginTop: 2 },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#0A0A0C",
    borderTopColor: colors.border,
    borderTopWidth: 1,
    padding: space.lg,
    paddingBottom: space.lg + 4,
  },
  toggleBtn: {
    borderRadius: radius.md,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  toggleText: { fontSize: 15, fontWeight: "700" },
  recJurosBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderColor: "rgba(245,158,11,0.4)",
    borderWidth: 1,
    backgroundColor: "rgba(245,158,11,0.10)",
    marginBottom: space.md,
  },
  recJurosText: { color: colors.warning, fontSize: 14, fontWeight: "700" },
});
