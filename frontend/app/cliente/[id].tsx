import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Linking,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/src/lib/api";
import { formatBRL, isoToBrDate } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

type Hist = Awaited<ReturnType<typeof api.clienteHistorico>>;

function StatusChip({ label, color }: { label: string; color: string }) {
  return (
    <View style={[s.chip, { borderColor: color }]}>
      <Text style={[s.chipText, { color }]}>{label}</Text>
    </View>
  );
}

export default function ClienteHistorico() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = useState<Hist | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.clienteHistorico(String(id)));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const c = data?.client;
  const r = data?.resumo;
  const tel = (c?.telefone || "").replace(/\D/g, "");

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.top}>
        <TouchableOpacity onPress={() => router.back()} style={s.iconBtn} testID="hist-back">
          <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={s.topTitle}>Histórico do cliente</Text>
        <View style={{ width: 44 }} />
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : !c ? (
        <Text style={s.empty}>Cliente não encontrado</Text>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: space.lg, paddingBottom: 60, gap: space.md }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={colors.primary} />
          }
        >
          {/* Cabeçalho do cliente */}
          <View style={s.headRow}>
            <View style={s.avatar}>
              <Text style={s.avatarText}>{c.nome.charAt(0).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.name} testID="hist-nome">{c.nome}</Text>
              <Text style={s.meta}>
                {c.cpf || "—"}{c.telefone ? ` · ${c.telefone}` : ""}
              </Text>
            </View>
            {tel.length >= 10 && (
              <TouchableOpacity
                style={s.waBtn}
                onPress={() => Linking.openURL(`https://wa.me/55${tel}`)}
                testID="hist-whatsapp"
              >
                <Ionicons name="logo-whatsapp" size={22} color="#25D366" />
              </TouchableOpacity>
            )}
          </View>

          {/* Resumo */}
          <View style={s.bigCard}>
            <Text style={s.eyebrow}>TOTAL DEVIDO</Text>
            <Text style={[s.bigValue, { color: (r?.total_devido ?? 0) > 0 ? colors.primary : colors.textPrimary }]} testID="hist-total-devido">
              {formatBRL(r?.total_devido ?? 0)}
            </Text>
            <Text style={s.hint}>
              {r?.cheques_abertos ?? 0} cheque(s) em aberto · {r?.emp_abertos ?? 0} empréstimo(s) em aberto
            </Text>
            <View style={s.splitRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.smallLabel}>✓ Juros pagos</Text>
                <Text style={[s.midValue, { color: colors.success }]} testID="hist-juros-pagos">
                  {formatBRL(r?.juros_pagos ?? 0)}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.smallLabel}>⏳ Juros a receber</Text>
                <Text style={[s.midValue, { color: colors.warning }]} testID="hist-juros-receber">
                  {formatBRL(r?.juros_a_receber ?? 0)}
                </Text>
              </View>
            </View>
          </View>

          {/* Empréstimos */}
          <Text style={s.section}>EMPRÉSTIMOS ({r?.emp_qtd ?? 0})</Text>
          {data!.emprestimos.length === 0 ? (
            <Text style={s.none}>Nenhum empréstimo</Text>
          ) : (
            data!.emprestimos.map((e) => (
              <TouchableOpacity
                key={e.emp_id}
                style={[s.item, e.vencido && s.itemVencido]}
                onPress={() => router.push(`/emprestimo/${e.emp_id}`)}
                testID={`hist-emp-${e.emp_id}`}
              >
                <View style={s.itemTop}>
                  <Text style={s.itemValue}>{formatBRL(e.valor_principal)}</Text>
                  {e.status === "quitado" ? (
                    <StatusChip label="QUITADO" color={colors.success} />
                  ) : e.vencido ? (
                    <StatusChip label="VENCIDO" color={colors.danger} />
                  ) : (
                    <StatusChip label="EM ABERTO" color={colors.primary} />
                  )}
                </View>
                <Text style={s.itemMeta}>
                  {isoToBrDate(e.data_emprestimo)} → {isoToBrDate(e.vencimento)} · {e.taxa}% {e.periodo_taxa === "mensal" ? "a.m." : "a.d."}
                </Text>
                <View style={s.itemRow}>
                  <Text style={s.itemSmall}>Juros pagos: <Text style={{ color: colors.success }}>{formatBRL(e.juros_pago)}</Text></Text>
                  {e.status === "aberto" && (
                    <Text style={s.itemSmall}>Deve: <Text style={{ color: colors.textPrimary }}>{formatBRL(e.devido)}</Text></Text>
                  )}
                </View>
              </TouchableOpacity>
            ))
          )}

          {/* Cheques */}
          <Text style={s.section}>CHEQUES ({r?.cheques_qtd ?? 0})</Text>
          {data!.cheques.length === 0 ? (
            <Text style={s.none}>Nenhum cheque</Text>
          ) : (
            data!.cheques.map((ch) => (
              <TouchableOpacity
                key={`${ch.op_id}-${ch.idx}`}
                style={[s.item, ch.vencido && s.itemVencido]}
                onPress={() => router.push(`/operacao/${ch.op_id}`)}
                testID={`hist-cheque-${ch.op_id}-${ch.idx}`}
              >
                <View style={s.itemTop}>
                  <Text style={s.itemValue}>{formatBRL(ch.valor)}</Text>
                  {ch.recebido ? (
                    <StatusChip label="RECEBIDO" color={colors.success} />
                  ) : ch.vencido ? (
                    <StatusChip label="VENCIDO" color={colors.danger} />
                  ) : (
                    <StatusChip label="EM ABERTO" color={colors.primary} />
                  )}
                </View>
                <Text style={s.itemMeta}>
                  {ch.label} · vence {isoToBrDate(ch.vencimento)}
                </Text>
                <View style={s.itemRow}>
                  <Text style={s.itemSmall}>Juros: <Text style={{ color: colors.textPrimary }}>{formatBRL(ch.juros)}</Text></Text>
                  <Text style={s.itemSmall}>Pagos: <Text style={{ color: colors.success }}>{formatBRL(ch.juros_pago)}</Text></Text>
                </View>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.md, paddingVertical: space.sm },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  topTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: "700" },
  empty: { color: colors.textSecondary, textAlign: "center", marginTop: 40, fontSize: 15 },
  headRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" },
  avatarText: { color: "#0a0a0a", fontSize: 22, fontWeight: "800" },
  name: { color: colors.textPrimary, fontSize: 20, fontWeight: "800" },
  meta: { color: colors.textTertiary, fontSize: 13, fontFamily: "monospace", marginTop: 2 },
  waBtn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  bigCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.lg },
  eyebrow: { color: colors.textTertiary, fontSize: 12, letterSpacing: 1.5, fontWeight: "700" },
  bigValue: { fontFamily: "monospace", fontSize: 30, fontWeight: "800", marginTop: 6 },
  hint: { color: colors.textSecondary, fontSize: 13, marginTop: 4 },
  splitRow: { flexDirection: "row", gap: space.md, marginTop: space.md, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.border },
  smallLabel: { color: colors.textSecondary, fontSize: 13 },
  midValue: { fontFamily: "monospace", fontSize: 17, fontWeight: "700", marginTop: 4 },
  section: { color: colors.textTertiary, fontSize: 12, letterSpacing: 1.5, fontWeight: "700", marginTop: space.sm },
  none: { color: colors.textTertiary, fontSize: 14 },
  item: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: space.md, gap: 4 },
  itemVencido: { borderColor: "rgba(239,68,68,0.55)", backgroundColor: "rgba(239,68,68,0.06)" },
  itemTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  itemValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 18, fontWeight: "700" },
  itemMeta: { color: colors.textSecondary, fontSize: 13 },
  itemRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 2 },
  itemSmall: { color: colors.textTertiary, fontSize: 13 },
  chip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  chipText: { fontSize: 11, fontWeight: "800", letterSpacing: 0.5 },
});
