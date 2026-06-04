import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import {
  brDateToISO,
  formatBRL,
  formatCurrencyInput,
  formatDateInput,
  isoToBrDate,
  parseBRL,
  todayISO,
} from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

import { getAuthToken } from "@/src/lib/api";
const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;
const authH = (): Record<string,string> => { const t = getAuthToken(); return t ? { Authorization: `Bearer ${t}` } : {}; };

type Mov = {
  id: string;
  tipo: "despesa" | "retirada" | "aporte";
  valor: number;
  descricao: string;
  data: string;
  vencimento?: string | null;
  pago?: boolean;
  data_pagamento?: string | null;
  created_at: string;
};

export default function DespesasScreen() {
  const router = useRouter();
  const [list, setList] = useState<Mov[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  const [valor, setValor] = useState("");
  const [desc, setDesc] = useState("");
  const [venc, setVenc] = useState(isoToBrDate(todayISO()));
  const [pago, setPago] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${BASE}/api/movimentos`, { headers: authH() });
      const data = (await r.json()) as Mov[];
      setList(data.filter((m) => m.tipo === "despesa"));
    } catch (e) {
      console.warn(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onSave = async () => {
    const v = parseBRL(valor);
    if (!v) { Alert.alert("Atenção", "Informe um valor."); return; }
    const vencISO = brDateToISO(venc);
    setSaving(true);
    try {
      await fetch(`${BASE}/api/movimentos`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authH() },
        body: JSON.stringify({
          tipo: "despesa",
          valor: v,
          descricao: desc,
          vencimento: vencISO,
          data: pago ? todayISO() : vencISO,
          pago,
        }),
      });
      setValor(""); setDesc(""); setVenc(isoToBrDate(todayISO())); setPago(false); setShowAdd(false);
      await load();
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally { setSaving(false); }
  };

  const togglePago = async (m: Mov) => {
    try {
      const url = m.pago
        ? `${BASE}/api/movimentos/${m.id}/desfazer-pagamento`
        : `${BASE}/api/movimentos/${m.id}/pagar`;
      await fetch(url, { method: "POST", headers: authH() });
      await load();
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    }
  };

  const remove = (m: Mov) => {
    Alert.alert("Excluir despesa?", m.descricao || "(sem descrição)", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Excluir", style: "destructive",
        onPress: async () => {
          try {
            await fetch(`${BASE}/api/movimentos/${m.id}`, { method: "DELETE", headers: authH() });
            await load();
          } catch (e: any) { Alert.alert("Erro", e?.message ?? "Falha"); }
        }
      }
    ]);
  };

  const totalPagas = list.filter((m) => m.pago).reduce((s, m) => s + m.valor, 0);
  const totalAPagar = list.filter((m) => !m.pago).reduce((s, m) => s + m.valor, 0);

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>Despesas</Text>
        <TouchableOpacity onPress={() => setShowAdd(true)} style={styles.iconBtn} testID="add-despesa">
          <Ionicons name="add-circle" size={26} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {/* Resumo */}
      <View style={styles.summary}>
        <View style={[styles.summaryCard, { borderColor: "rgba(245,158,11,0.4)" }]}>
          <Text style={styles.summaryLabel}>A PAGAR</Text>
          <Text style={[styles.summaryValue, { color: colors.warning }]}>{formatBRL(totalAPagar)}</Text>
          <Text style={styles.summaryMeta}>{list.filter((m) => !m.pago).length} pendente(s)</Text>
        </View>
        <View style={[styles.summaryCard, { borderColor: "rgba(239,68,68,0.4)" }]}>
          <Text style={styles.summaryLabel}>PAGAS</Text>
          <Text style={[styles.summaryValue, { color: colors.danger }]}>{formatBRL(totalPagas)}</Text>
          <Text style={styles.summaryMeta}>{list.filter((m) => m.pago).length} despesa(s)</Text>
        </View>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={list.sort((a, b) => (a.pago === b.pago ? 0 : a.pago ? 1 : -1))}
          keyExtractor={(it) => it.id}
          contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
          ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={colors.primary} />}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="receipt-outline" size={48} color={colors.textTertiary} />
              <Text style={styles.emptyText}>Nenhuma despesa</Text>
              <Text style={styles.emptyHint}>Toque em + para cadastrar</Text>
            </View>
          }
          renderItem={({ item }) => {
            const venc = item.vencimento || item.data;
            const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
            const vencD = new Date(`${venc}T00:00:00`);
            const dias = Math.round((vencD.getTime() - hoje.getTime()) / 86400000);
            const vencido = !item.pago && dias < 0;
            return (
              <View style={[styles.card, item.pago && { opacity: 0.7 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardDesc, item.pago && { textDecorationLine: "line-through" }]}>
                    {item.descricao || "(sem descrição)"}
                  </Text>
                  <Text style={styles.cardMeta}>
                    Venc {isoToBrDate(venc)}
                    {!item.pago && (
                      <Text style={{ color: vencido ? colors.danger : colors.textTertiary }}>
                        {" · "}{vencido ? `Vencida há ${-dias}d` : dias === 0 ? "Vence hoje" : `Vence em ${dias}d`}
                      </Text>
                    )}
                    {item.pago && item.data_pagamento && (
                      <Text style={{ color: colors.primary }}> · Pago em {isoToBrDate(item.data_pagamento)}</Text>
                    )}
                  </Text>
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  <Text style={[styles.cardValor, { color: item.pago ? colors.textTertiary : colors.warning }]}>
                    {formatBRL(item.valor)}
                  </Text>
                  <View style={{ flexDirection: "row", gap: 6, marginTop: 6 }}>
                    <TouchableOpacity
                      style={[styles.actionBtn, { backgroundColor: item.pago ? colors.surfaceElevated : colors.primary }]}
                      onPress={() => togglePago(item)}
                      testID={`pagar-${item.id}`}
                    >
                      <Ionicons
                        name={item.pago ? "refresh" : "checkmark-circle"}
                        size={14}
                        color={item.pago ? colors.textPrimary : "#0a0a0a"}
                      />
                      <Text style={[styles.actionText, { color: item.pago ? colors.textPrimary : "#0a0a0a" }]}>
                        {item.pago ? "Desfazer" : "Pago"}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => remove(item)} style={styles.actionDelBtn}>
                      <Ionicons name="trash-outline" size={14} color={colors.danger} />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            );
          }}
        />
      )}

      <Modal visible={showAdd} animationType="slide" transparent onRequestClose={() => setShowAdd(false)}>
        <KeyboardAvoidingView style={{ flex: 1, justifyContent: "flex-end" }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <TouchableOpacity style={{ ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.6)" }} onPress={() => setShowAdd(false)} />
          <View style={styles.sheet}>
            <View style={styles.drag} />
            <Text style={styles.sheetTitle}>Nova despesa</Text>

            <Text style={styles.fieldLabel}>Valor</Text>
            <View style={{ position: "relative", justifyContent: "center" }}>
              <Text style={styles.prefix}>R$</Text>
              <TextInput
                style={[styles.input, { paddingLeft: 36 }]}
                value={valor}
                onChangeText={(t) => setValor(formatCurrencyInput(t))}
                keyboardType="numeric"
                placeholder="0,00"
                placeholderTextColor={colors.textTertiary}
                testID="desp-valor"
              />
            </View>

            <Text style={styles.fieldLabel}>Descrição</Text>
            <TextInput
              style={styles.input}
              value={desc}
              onChangeText={setDesc}
              placeholder="ex: aluguel, água, luz..."
              placeholderTextColor={colors.textTertiary}
              testID="desp-desc"
            />

            <Text style={styles.fieldLabel}>Data de vencimento</Text>
            <TextInput
              style={styles.input}
              value={venc}
              onChangeText={(t) => setVenc(formatDateInput(t))}
              keyboardType="numeric"
              placeholder="DD/MM/AAAA"
              placeholderTextColor={colors.textTertiary}
              testID="desp-venc"
            />

            <TouchableOpacity
              style={[styles.checkRow, pago && { borderColor: colors.primary, backgroundColor: "rgba(16,185,129,0.08)" }]}
              onPress={() => setPago((v) => !v)}
              testID="desp-pago"
            >
              <Ionicons
                name={pago ? "checkbox" : "square-outline"}
                size={22}
                color={pago ? colors.primary : colors.textTertiary}
              />
              <Text style={[styles.checkText, pago && { color: colors.primary }]}>
                Já está paga (subtrair do saldo agora)
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.saveBtn, saving && { opacity: 0.6 }]}
              disabled={saving}
              onPress={onSave}
              testID="desp-salvar"
            >
              {saving ? <ActivityIndicator color="#0a0a0a" /> : <Text style={styles.saveBtnText}>Salvar</Text>}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.md, paddingVertical: space.sm },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  topTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: "700" },
  summary: { flexDirection: "row", gap: 10, paddingHorizontal: space.lg, marginBottom: space.md },
  summaryCard: { flex: 1, backgroundColor: colors.surface, borderWidth: 1, borderRadius: radius.lg, padding: space.md },
  summaryLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, fontWeight: "700" },
  summaryValue: { fontFamily: "monospace", fontSize: 18, fontWeight: "700", marginTop: 4 },
  summaryMeta: { color: colors.textTertiary, fontSize: 10, marginTop: 2 },
  card: { flexDirection: "row", gap: 12, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.md },
  cardDesc: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  cardMeta: { color: colors.textTertiary, fontSize: 11, marginTop: 2 },
  cardValor: { fontFamily: "monospace", fontSize: 14, fontWeight: "700" },
  actionBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  actionText: { fontSize: 11, fontWeight: "700" },
  actionDelBtn: { width: 28, height: 28, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, borderColor: colors.border, borderWidth: 1 },
  empty: { alignItems: "center", marginTop: 60, gap: 6 },
  emptyText: { color: colors.textPrimary, fontSize: 14, fontWeight: "700", marginTop: 8 },
  emptyHint: { color: colors.textTertiary, fontSize: 12 },
  sheet: { backgroundColor: colors.surface, borderTopColor: colors.border, borderTopWidth: 1, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: space.xl, paddingBottom: space.xxl },
  drag: { width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, alignSelf: "center", marginBottom: space.lg },
  sheetTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: "700", marginBottom: space.lg },
  fieldLabel: { color: colors.textSecondary, fontSize: 12, marginBottom: 6, marginTop: 10 },
  input: { backgroundColor: colors.inputBg, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 12, color: colors.textPrimary, fontSize: 15 },
  prefix: { position: "absolute", left: 12, color: colors.textTertiary, fontSize: 14, fontWeight: "600", zIndex: 1 },
  checkRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 14, padding: 12, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md },
  checkText: { color: colors.textSecondary, fontSize: 13, flex: 1 },
  saveBtn: { marginTop: space.lg, backgroundColor: colors.primary, paddingVertical: 14, borderRadius: radius.md, alignItems: "center" },
  saveBtnText: { color: "#0a0a0a", fontWeight: "700", fontSize: 15 },
});
