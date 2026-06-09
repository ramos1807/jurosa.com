import { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { api, Cheque, Client, Operacao } from "@/src/lib/api";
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

type ChequeForm = {
  numero: string;
  banco: string;
  observacao: string;
  valorText: string;
  vencText: string;
  recebido?: boolean;
};

export default function EditarOperacao() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [op, setOp] = useState<Operacao | null>(null);
  const [clientes, setClientes] = useState<Client[]>([]);
  const [showPicker, setShowPicker] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [clienteId, setClienteId] = useState<string | null>(null);
  const [clienteNome, setClienteNome] = useState("");
  const [tipoJuros, setTipoJuros] = useState<"simples" | "composto">("simples");
  const [periodoTaxa, setPeriodoTaxa] = useState<"mensal" | "diaria">("mensal");
  const [taxaText, setTaxaText] = useState("5,00");
  const [dataOpText, setDataOpText] = useState(isoToBrDate(todayISO()));
  const [despesaText, setDespesaText] = useState("");
  const [obs, setObs] = useState("");
  const [cheques, setCheques] = useState<ChequeForm[]>([]);

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const [o, cs] = await Promise.all([api.getOperation(id), api.listClients()]);
        setOp(o);
        setClientes(cs);
        setClienteId(o.client_id || null);
        setClienteNome(o.client_name || "");
        setTipoJuros(o.tipo_juros);
        setPeriodoTaxa(o.periodo_taxa);
        setTaxaText(String(o.taxa).replace(".", ","));
        setDataOpText(isoToBrDate(o.data_operacao));
        setDespesaText(o.despesa ? formatCurrencyInput(String(Math.round(o.despesa * 100))) : "");
        setObs(o.observacoes || "");
        setCheques(
          o.cheques.map((c) => ({
            numero: c.numero || "",
            banco: c.banco || "",
            observacao: c.observacao || "",
            valorText: formatCurrencyInput(String(Math.round(c.valor * 100))),
            vencText: isoToBrDate(c.vencimento),
            recebido: c.recebido,
          })),
        );
      } catch (e: any) {
        Alert.alert("Erro", e?.message ?? "Falha");
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  const normalize = (s: string) =>
    (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

  const clientesFiltrados = useMemo(() => {
    const q = normalize(clienteNome);
    if (!q) return clientes;
    return clientes.filter((c) => {
      const nome = normalize(c.nome);
      const cpf = (c.cpf || "").replace(/\D/g, "");
      const tel = (c.telefone || "").replace(/\D/g, "");
      const qD = q.replace(/\D/g, "");
      return nome.includes(q) || (qD && (cpf.includes(qD) || tel.includes(qD)));
    });
  }, [clienteNome, clientes]);

  const addCheque = () => {
    setCheques((arr) => [...arr, { numero: "", banco: "", observacao: "", valorText: "", vencText: "" }]);
  };

  const removeCheque = (i: number) => {
    if (cheques[i]?.recebido) {
      Alert.alert(
        "Cheque já recebido",
        "Este cheque está marcado como recebido. Remover irá descartar o registro de recebimento. Continuar?",
        [
          { text: "Cancelar", style: "cancel" },
          { text: "Remover", style: "destructive", onPress: () => setCheques((arr) => arr.filter((_, x) => x !== i)) },
        ],
      );
      return;
    }
    setCheques((arr) => arr.filter((_, x) => x !== i));
  };

  const updateCheque = (i: number, patch: Partial<ChequeForm>) => {
    setCheques((arr) => arr.map((c, x) => (x === i ? { ...c, ...patch } : c)));
  };

  const onSave = async () => {
    if (cheques.length === 0) {
      Alert.alert("Atenção", "Adicione ao menos 1 cheque.");
      return;
    }
    const taxaNum = parseFloat(taxaText.replace(",", ".")) || 0;
    const despesaNum = parseBRL(despesaText);
    const dataOp = brDateToISO(dataOpText) ?? todayISO();
    const chequesPayload: Cheque[] = [];
    for (const c of cheques) {
      const valor = parseBRL(c.valorText);
      const venc = brDateToISO(c.vencText);
      if (!valor || !venc) {
        Alert.alert("Atenção", "Preencha valor e vencimento de todos os cheques.");
        return;
      }
      chequesPayload.push({
        numero: c.numero,
        banco: c.banco,
        observacao: c.observacao,
        valor,
        vencimento: venc,
      });
    }
    setSaving(true);
    try {
      await api.updateOperation(id!, {
        client_id: clienteId,
        client_name: clienteNome,
        cheques: chequesPayload,
        tipo_juros: tipoJuros,
        taxa: taxaNum,
        periodo_taxa: periodoTaxa,
        data_operacao: dataOp,
        despesa: despesaNum,
        observacoes: obs,
      });
      router.back();
    } catch (e: any) {
      Alert.alert("Erro ao salvar", String(e?.message ?? "").replace(/[{}"]/g, ""));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={s.safe}>
        <ActivityIndicator color={colors.primary} style={{ marginTop: 60 }} />
      </SafeAreaView>
    );
  }
  if (!op) {
    return (
      <SafeAreaView style={s.safe}>
        <Text style={{ color: colors.textSecondary, padding: 24 }}>Operação não encontrada</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={s.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={s.topTitle}>Editar Operação</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
          {/* Cliente */}
          <View style={s.card}>
            <Text style={s.section}>CLIENTE</Text>
            <View style={s.clientRow}>
              <Ionicons name="person-circle-outline" size={22} color={colors.textSecondary} />
              <TextInput
                style={s.clientInput}
                value={clienteNome}
                onChangeText={(t) => { setClienteNome(t); setClienteId(null); setShowPicker(true); }}
                onFocus={() => setShowPicker(true)}
                placeholder="Digite o nome do cliente..."
                placeholderTextColor={colors.textTertiary}
                autoCapitalize="words"
              />
              <TouchableOpacity onPress={() => setShowPicker((v) => !v)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Ionicons name={showPicker ? "chevron-up" : "chevron-down"} size={18} color={colors.textTertiary} />
              </TouchableOpacity>
            </View>
            {showPicker && clientesFiltrados.length > 0 && (
              <View style={s.list}>
                {clientesFiltrados.slice(0, 6).map((c) => (
                  <TouchableOpacity key={c.id} style={s.listItem} onPress={() => { setClienteNome(c.nome); setClienteId(c.id); setShowPicker(false); }}>
                    <Text style={{ color: colors.textPrimary, fontSize: 14, fontWeight: "600" }}>{c.nome}</Text>
                    {c.telefone && <Text style={{ color: colors.textTertiary, fontSize: 11 }}>{c.telefone}</Text>}
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>

          {/* Taxa & Datas */}
          <View style={s.card}>
            <Text style={s.section}>TAXA E DATAS</Text>
            <View style={s.rowFields}>
              <View style={{ flex: 1 }}>
                <Text style={s.lbl}>Taxa (%)</Text>
                <TextInput style={s.input} value={taxaText} onChangeText={setTaxaText} keyboardType="numeric" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.lbl}>Período</Text>
                <View style={s.segRow}>
                  <TouchableOpacity style={[s.seg, periodoTaxa === "mensal" && s.segActive]} onPress={() => setPeriodoTaxa("mensal")}>
                    <Text style={[s.segText, periodoTaxa === "mensal" && s.segTextActive]}>Mês</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.seg, periodoTaxa === "diaria" && s.segActive]} onPress={() => setPeriodoTaxa("diaria")}>
                    <Text style={[s.segText, periodoTaxa === "diaria" && s.segTextActive]}>Dia</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
            <View style={s.rowFields}>
              <View style={{ flex: 1 }}>
                <Text style={s.lbl}>Data operação</Text>
                <TextInput style={s.input} value={dataOpText} onChangeText={(t) => setDataOpText(formatDateInput(t))} keyboardType="numeric" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.lbl}>Tipo de juros</Text>
                <View style={s.segRow}>
                  <TouchableOpacity style={[s.seg, tipoJuros === "simples" && s.segActive]} onPress={() => setTipoJuros("simples")}>
                    <Text style={[s.segText, tipoJuros === "simples" && s.segTextActive]}>Simples</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.seg, tipoJuros === "composto" && s.segActive]} onPress={() => setTipoJuros("composto")}>
                    <Text style={[s.segText, tipoJuros === "composto" && s.segTextActive]}>Composto</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
            <Text style={s.lbl}>Despesa adicional</Text>
            <TextInput style={s.input} value={despesaText} onChangeText={(t) => setDespesaText(formatCurrencyInput(t))} keyboardType="numeric" placeholder="0,00" placeholderTextColor={colors.textTertiary} />
          </View>

          {/* Cheques */}
          <View style={s.card}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <Text style={s.section}>CHEQUES ({cheques.length})</Text>
              <TouchableOpacity onPress={addCheque} style={s.addBtn}>
                <Ionicons name="add-circle" size={16} color={colors.primary} />
                <Text style={{ color: colors.primary, fontSize: 12, fontWeight: "700" }}>Adicionar</Text>
              </TouchableOpacity>
            </View>
            {cheques.map((c, i) => (
              <View key={i} style={s.chequeBox}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <Text style={{ color: colors.primary, fontWeight: "700", fontSize: 12 }}>
                    CHEQUE {i + 1} {c.recebido && <Text style={{ color: colors.warning }}>· RECEBIDO</Text>}
                  </Text>
                  <TouchableOpacity onPress={() => removeCheque(i)} style={s.delBtn}>
                    <Ionicons name="trash-outline" size={14} color={colors.danger} />
                  </TouchableOpacity>
                </View>
                <View style={s.rowFields}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.lblSmall}>Valor (R$)</Text>
                    <TextInput style={s.input} value={c.valorText} onChangeText={(t) => updateCheque(i, { valorText: formatCurrencyInput(t) })} keyboardType="numeric" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.lblSmall}>Vencimento</Text>
                    <TextInput style={s.input} value={c.vencText} onChangeText={(t) => updateCheque(i, { vencText: formatDateInput(t) })} keyboardType="numeric" placeholder="DD/MM/AAAA" placeholderTextColor={colors.textTertiary} />
                  </View>
                </View>
                <View style={s.rowFields}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.lblSmall}>Número</Text>
                    <TextInput style={s.input} value={c.numero} onChangeText={(t) => updateCheque(i, { numero: t })} placeholder="opcional" placeholderTextColor={colors.textTertiary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.lblSmall}>Banco</Text>
                    <TextInput style={s.input} value={c.banco} onChangeText={(t) => updateCheque(i, { banco: t })} placeholder="opcional" placeholderTextColor={colors.textTertiary} />
                  </View>
                </View>
                <Text style={s.lblSmall}>Observação</Text>
                <TextInput style={s.input} value={c.observacao} onChangeText={(t) => updateCheque(i, { observacao: t })} placeholder="opcional" placeholderTextColor={colors.textTertiary} />
              </View>
            ))}
          </View>

          {/* Obs */}
          <View style={s.card}>
            <Text style={s.section}>OBSERVAÇÕES INTERNAS</Text>
            <TextInput style={[s.input, { minHeight: 60, textAlignVertical: "top" }]} value={obs} onChangeText={setObs} multiline placeholder="Notas internas" placeholderTextColor={colors.textTertiary} />
          </View>

          <TouchableOpacity style={[s.saveBtn, saving && { opacity: 0.6 }]} disabled={saving} onPress={onSave}>
            {saving ? <ActivityIndicator color="#0a0a0a" /> : (
              <>
                <Ionicons name="checkmark-circle" size={20} color="#0a0a0a" />
                <Text style={s.saveBtnText}>Salvar alterações</Text>
              </>
            )}
          </TouchableOpacity>

          <Text style={s.hint}>
            ℹ️ Juros serão recalculados automaticamente conforme nova taxa e datas. Cheques já recebidos preservam seu status quando o número/banco/valor permanecem iguais.
          </Text>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: space.md, paddingVertical: space.sm },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  topTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: "700" },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md },
  section: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1.5, fontWeight: "700", marginBottom: 6 },
  lbl: { color: colors.textSecondary, fontSize: 12, marginBottom: 4, marginTop: 8 },
  lblSmall: { color: colors.textTertiary, fontSize: 11, marginBottom: 4, marginTop: 6 },
  input: { backgroundColor: colors.bg, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 10, paddingVertical: 10, color: colors.textPrimary, fontSize: 14 },
  rowFields: { flexDirection: "row", gap: 10 },
  segRow: { flexDirection: "row", gap: 6, backgroundColor: colors.bg, borderRadius: radius.md, padding: 2 },
  seg: { flex: 1, paddingVertical: 8, borderRadius: radius.sm, alignItems: "center" },
  segActive: { backgroundColor: colors.primary },
  segText: { color: colors.textSecondary, fontSize: 12, fontWeight: "600" },
  segTextActive: { color: "#0a0a0a", fontWeight: "700" },
  clientRow: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.bg, borderRadius: radius.md, paddingHorizontal: 10, paddingVertical: 8, borderColor: colors.border, borderWidth: 1 },
  clientInput: { flex: 1, color: colors.textPrimary, fontSize: 14 },
  list: { backgroundColor: colors.bg, marginTop: 8, borderRadius: radius.md, borderColor: colors.border, borderWidth: 1 },
  listItem: { padding: 10, borderBottomColor: colors.border, borderBottomWidth: 1 },
  chequeBox: { backgroundColor: colors.bg, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: 12, marginBottom: 10 },
  addBtn: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "rgba(16,185,129,0.12)", paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill },
  delBtn: { width: 28, height: 28, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, borderColor: colors.danger, borderWidth: 1 },
  saveBtn: { backgroundColor: colors.primary, paddingVertical: 14, borderRadius: radius.md, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  saveBtnText: { color: "#0a0a0a", fontSize: 15, fontWeight: "700" },
  hint: { color: colors.textTertiary, fontSize: 11, marginTop: 12, lineHeight: 16, textAlign: "center" },
});
