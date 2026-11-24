import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  ScrollView,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { formatBRL, isoToBrDate } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";
import { api } from "@/src/lib/api";

type PagaItem = {
  type: "cheque" | "emprestimo";
  id: string;
  op_id?: string;
  idx?: number;
  client_id?: string | null;
  client_name: string;
  valor: number;
  valor_principal?: number;
  juros: number;
  juros_pago?: number;
  liquido?: number;
  data: string;
  data_operacao?: string;
  data_recebimento?: string;
  data_quitacao?: string;
  data_emprestimo?: string;
  data_vencimento?: string;
  vencimento?: string;
  dias_usados?: number;
  prazo_dias?: number;
  label: string;
  banco?: string;
  observacao?: string;
  observacoes?: string;
  antecipado?: boolean;
  juros_pagamentos?: Array<{ valor: number; data: string; dias_usados?: number; tipo?: string }>;
};

export default function DividasPagas() {
  const router = useRouter();
  const [data, setData] = useState<{ total: number; qtd: number; items: PagaItem[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<PagaItem | null>(null);
  const [reverting, setReverting] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.dividasPagas();
      setData(res as any);
    } catch (e) {
      console.warn("dividasPagas error", e);
      setData({ total: 0, qtd: 0, items: [] });
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const reverter = (it: PagaItem) => {
    const titulo = it.type === "cheque" ? "Reverter cheque?" : "Reabrir empréstimo?";
    const msg = it.type === "cheque"
      ? `O cheque de ${it.client_name} voltará pra lista de dívidas em aberto.`
      : `O empréstimo de ${it.client_name} voltará pra lista de dívidas ativas.`;
    Alert.alert(titulo, msg, [
      { text: "Cancelar", style: "cancel" },
      {
        text: it.type === "cheque" ? "Reverter" : "Reabrir",
        style: "destructive",
        onPress: async () => {
          setReverting(true);
          try {
            if (it.type === "cheque" && it.op_id != null && it.idx != null) {
              await api.devolverCheque(it.op_id, it.idx);
            } else if (it.type === "emprestimo") {
              await api.reabrirEmprestimo(it.id);
            }
            setSelected(null);
            await load();
            Alert.alert("Pronto!", "Dívida voltou pra lista ativa.");
          } catch (e: any) {
            Alert.alert("Erro", e?.message ?? "Falha ao reverter.");
          } finally {
            setReverting(false);
          }
        },
      },
    ]);
  };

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
        <Text style={s.hint}>{data?.qtd ?? 0} pagamento(s) · Toque pra ver detalhes</Text>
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
            <TouchableOpacity
              style={s.card}
              testID={`paga-${item.id}`}
              activeOpacity={0.85}
              onPress={() => setSelected(item)}
            >
              <View style={s.row}>
                <View style={s.badge}>
                  <Ionicons name={item.type === "cheque" ? "document-text-outline" : "cash-outline"} size={12} color={colors.primary} />
                  <Text style={s.badgeText}>{item.type === "cheque" ? "CHEQUE" : "EMPRÉSTIMO"}</Text>
                </View>
                <Text style={s.data}>{isoToBrDate(item.data)}</Text>
              </View>
              <Text style={s.client}>{item.client_name}</Text>
              <Text style={s.label2}>{item.label}{item.antecipado ? " · antecipado" : ""}</Text>
              <View style={s.valRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.miniLabel}>Recebido</Text>
                  <Text style={s.miniValue}>{formatBRL(item.valor)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.miniLabel}>Juros pago</Text>
                  <Text style={[s.miniValue, { color: colors.primary }]}>{formatBRL(item.juros_pago ?? item.juros)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.miniLabel}>Dias</Text>
                  <Text style={s.miniValue}>{item.dias_usados ?? 0}d</Text>
                </View>
              </View>
              <View style={s.chevRow}>
                <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
              </View>
            </TouchableOpacity>
          )}
        />
      )}

      {/* Modal de detalhe */}
      <Modal visible={!!selected} animationType="slide" transparent onRequestClose={() => setSelected(null)}>
        <View style={s.modalBg}>
          <TouchableOpacity style={s.backdrop} onPress={() => setSelected(null)} />
          <View style={s.sheet}>
            <View style={s.drag} />
            {selected && (
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: space.md }}>
                  <View style={s.badge}>
                    <Ionicons name={selected.type === "cheque" ? "document-text-outline" : "cash-outline"} size={12} color={colors.primary} />
                    <Text style={s.badgeText}>{selected.type === "cheque" ? "CHEQUE" : "EMPRÉSTIMO"}</Text>
                  </View>
                  {selected.antecipado && (
                    <View style={[s.badge, { backgroundColor: "rgba(245,158,11,0.12)", borderColor: "rgba(245,158,11,0.25)" }]}>
                      <Text style={[s.badgeText, { color: colors.warning }]}>QUITADO ANTECIPADO</Text>
                    </View>
                  )}
                </View>

                <Text style={s.sheetTitle}>{selected.client_name}</Text>
                <Text style={s.sheetSub}>{selected.label}</Text>

                {/* Grid principal */}
                <View style={s.grid}>
                  <Cell label="Valor recebido" value={formatBRL(selected.valor)} accent={colors.primary} />
                  <Cell label="Juros pago" value={formatBRL(selected.juros_pago ?? selected.juros)} accent={colors.primary} />
                  {selected.type === "cheque" ? (
                    <>
                      <Cell label="Líquido entregue" value={formatBRL(selected.liquido ?? 0)} />
                      <Cell label="Dias entre operação e recebimento" value={`${selected.dias_usados ?? 0} dias`} />
                    </>
                  ) : (
                    <>
                      <Cell label="Principal" value={formatBRL(selected.valor_principal ?? 0)} />
                      <Cell label="Dias usados" value={`${selected.dias_usados ?? 0} dias`} />
                    </>
                  )}
                </View>

                {/* Datas */}
                <Text style={s.section}>📅 DATAS</Text>
                <View style={s.dates}>
                  {selected.type === "cheque" ? (
                    <>
                      <DateRow label="Operação" iso={selected.data_operacao} />
                      <DateRow label="Vencimento original" iso={selected.vencimento} />
                      <DateRow label="Recebimento" iso={selected.data_recebimento} highlight />
                    </>
                  ) : (
                    <>
                      <DateRow label="Empréstimo" iso={selected.data_emprestimo} />
                      <DateRow label="Vencimento" iso={selected.data_vencimento} />
                      <DateRow label="Quitação" iso={selected.data_quitacao} highlight />
                    </>
                  )}
                </View>

                {/* Histórico de recebimentos de juros (empréstimos) */}
                {selected.type === "emprestimo" && (selected.juros_pagamentos?.length ?? 0) > 0 && (
                  <>
                    <Text style={s.section}>💰 HISTÓRICO DE JUROS RECEBIDOS</Text>
                    <View style={s.histList}>
                      {(selected.juros_pagamentos ?? []).map((p, i) => (
                        <View key={i} style={s.histItem}>
                          <View style={{ flex: 1 }}>
                            <Text style={s.histDate}>{isoToBrDate(p.data)}</Text>
                            <Text style={s.histDays}>{p.dias_usados ?? 0} dias{p.tipo === "quitacao" ? " · quitação" : ""}</Text>
                          </View>
                          <Text style={s.histValue}>{formatBRL(p.valor)}</Text>
                        </View>
                      ))}
                    </View>
                  </>
                )}

                {/* Banco/Obs */}
                {(selected.banco || selected.observacao || selected.observacoes) && (
                  <>
                    <Text style={s.section}>📝 OBSERVAÇÕES</Text>
                    {selected.banco ? <Text style={s.obs}>Banco: {selected.banco}</Text> : null}
                    {selected.observacao ? <Text style={s.obs}>{selected.observacao}</Text> : null}
                    {selected.observacoes ? <Text style={s.obs}>{selected.observacoes}</Text> : null}
                  </>
                )}

                {/* Botão Reverter */}
                <TouchableOpacity
                  style={[s.revertBtn, reverting && { opacity: 0.6 }]}
                  disabled={reverting}
                  onPress={() => reverter(selected)}
                  testID="btn-reverter"
                >
                  {reverting ? <ActivityIndicator color={colors.warning} /> : (
                    <>
                      <Ionicons name="arrow-undo-circle" size={18} color={colors.warning} />
                      <Text style={s.revertText}>
                        {selected.type === "cheque" ? "Reverter pra dívida ativa" : "Reabrir empréstimo"}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity style={s.closeBtn} onPress={() => setSelected(null)}>
                  <Text style={s.closeText}>Fechar</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function Cell({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <View style={s.cell}>
      <Text style={s.cellLabel}>{label}</Text>
      <Text style={[s.cellValue, accent ? { color: accent } : null]}>{value}</Text>
    </View>
  );
}

function DateRow({ label, iso, highlight }: { label: string; iso?: string; highlight?: boolean }) {
  if (!iso) return null;
  return (
    <View style={s.dateRow}>
      <Text style={s.dateLabel}>{label}</Text>
      <Text style={[s.dateValue, highlight ? { color: colors.primary, fontWeight: "700" } : null]}>{isoToBrDate(iso)}</Text>
    </View>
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
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.md, position: "relative" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 },
  badge: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "rgba(16,185,129,0.12)", borderColor: "rgba(16,185,129,0.25)", borderWidth: 1, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.sm },
  badgeText: { color: colors.primary, fontSize: 9, fontWeight: "700", letterSpacing: 0.5 },
  data: { color: colors.textTertiary, fontSize: 11, fontFamily: "monospace" },
  client: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  label2: { color: colors.textTertiary, fontSize: 11, marginTop: 2 },
  valRow: { flexDirection: "row", marginTop: 10, gap: space.md },
  miniLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
  miniValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 12, fontWeight: "700", marginTop: 2 },
  chevRow: { position: "absolute", right: 10, top: 10 },
  empty: { alignItems: "center", marginTop: 80, gap: 8 },
  emptyText: { color: colors.textSecondary, fontSize: 14, fontWeight: "600", marginTop: 8 },

  // modal
  modalBg: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.6)" },
  sheet: { backgroundColor: colors.surface, borderTopColor: colors.border, borderTopWidth: 1, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: space.lg, paddingBottom: space.xxl, maxHeight: "88%" },
  drag: { width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, alignSelf: "center", marginBottom: space.md },
  sheetTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: "700" },
  sheetSub: { color: colors.textTertiary, fontSize: 12, marginTop: 2, marginBottom: space.md },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginBottom: space.md },
  cell: { flexBasis: "47%", flexGrow: 1, padding: 10, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, backgroundColor: colors.inputBg },
  cellLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 0.8, textTransform: "uppercase" },
  cellValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 14, fontWeight: "700", marginTop: 4 },
  section: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1.5, fontWeight: "700", marginTop: space.md, marginBottom: 6 },
  dates: { backgroundColor: colors.inputBg, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: 10 },
  dateRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 6 },
  dateLabel: { color: colors.textSecondary, fontSize: 12 },
  dateValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 13 },
  histList: { backgroundColor: colors.inputBg, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: 10 },
  histItem: { flexDirection: "row", alignItems: "center", paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border },
  histDate: { color: colors.textPrimary, fontSize: 13, fontWeight: "600" },
  histDays: { color: colors.textTertiary, fontSize: 11, marginTop: 2 },
  histValue: { color: colors.primary, fontFamily: "monospace", fontSize: 14, fontWeight: "700" },
  obs: { color: colors.textSecondary, fontSize: 13, marginBottom: 4 },
  revertBtn: { marginTop: space.lg, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: "rgba(245,158,11,0.10)", borderColor: "rgba(245,158,11,0.35)", borderWidth: 1, paddingVertical: 14, borderRadius: radius.md },
  revertText: { color: colors.warning, fontWeight: "700", fontSize: 14 },
  closeBtn: { marginTop: 10, paddingVertical: 12, alignItems: "center" },
  closeText: { color: colors.textTertiary, fontSize: 13 },
});
