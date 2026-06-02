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
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { api, Cheque, Client } from "@/src/lib/api";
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

type ChequeDraft = {
  numero: string;
  banco: string;
  valorText: string; // formatted
  vencimentoText: string; // DD/MM/YYYY
};

const emptyCheque = (): ChequeDraft => ({ numero: "", banco: "", valorText: "", vencimentoText: "" });

export default function NovaOperacao() {
  const router = useRouter();

  const [tipoJuros, setTipoJuros] = useState<"simples" | "composto">("simples");
  const [periodoTaxa, setPeriodoTaxa] = useState<"mensal" | "diaria">("mensal");
  const [taxaText, setTaxaText] = useState("5,00");
  const [dataOperacaoText, setDataOperacaoText] = useState(isoToBrDate(todayISO()));
  const [observacoes, setObservacoes] = useState("");
  const [clienteNome, setClienteNome] = useState("");
  const [clienteId, setClienteId] = useState<string | null>(null);

  const [cheques, setCheques] = useState<ChequeDraft[]>([emptyCheque()]);

  const [preview, setPreview] = useState<{
    cheques: Cheque[];
    total_bruto: number;
    total_juros: number;
    total_liquido: number;
    dias_medio: number;
  } | null>(null);
  const [calculating, setCalculating] = useState(false);
  const [saving, setSaving] = useState(false);

  const [clientes, setClientes] = useState<Client[]>([]);
  const [showClientPicker, setShowClientPicker] = useState(false);

  useEffect(() => {
    api.listClients().then(setClientes).catch(() => {});
  }, []);

  const taxaNum = useMemo(() => {
    const v = taxaText.replace(",", ".");
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  }, [taxaText]);

  const dataOperacaoISO = useMemo(
    () => brDateToISO(dataOperacaoText) ?? todayISO(),
    [dataOperacaoText],
  );

  // Build cheques payload for backend
  const buildPayloadCheques = useCallback((): Cheque[] => {
    return cheques
      .map((c) => {
        const valor = parseBRL(c.valorText);
        const vencISO = brDateToISO(c.vencimentoText);
        if (!valor || !vencISO) return null;
        return {
          numero: c.numero,
          banco: c.banco,
          valor,
          vencimento: vencISO,
        } as Cheque;
      })
      .filter(Boolean) as Cheque[];
  }, [cheques]);

  // Live recalculation (debounced via effect)
  useEffect(() => {
    const validCheques = buildPayloadCheques();
    if (validCheques.length === 0 || taxaNum <= 0) {
      setPreview(null);
      return;
    }
    setCalculating(true);
    const t = setTimeout(async () => {
      try {
        const res = await api.calc({
          cheques: validCheques,
          tipo_juros: tipoJuros,
          taxa: taxaNum,
          periodo_taxa: periodoTaxa,
          data_operacao: dataOperacaoISO,
        });
        setPreview(res);
      } catch (e) {
        console.warn("calc", e);
      } finally {
        setCalculating(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [buildPayloadCheques, taxaNum, tipoJuros, periodoTaxa, dataOperacaoISO]);

  const addCheque = () => setCheques((arr) => [...arr, emptyCheque()]);
  const removeCheque = (idx: number) =>
    setCheques((arr) => (arr.length > 1 ? arr.filter((_, i) => i !== idx) : arr));
  const updateCheque = (idx: number, patch: Partial<ChequeDraft>) =>
    setCheques((arr) => arr.map((c, i) => (i === idx ? { ...c, ...patch } : c)));

  const onSave = async () => {
    const payloadCheques = buildPayloadCheques();
    if (payloadCheques.length === 0) {
      Alert.alert("Atenção", "Preencha valor e vencimento de pelo menos 1 cheque.");
      return;
    }
    if (taxaNum <= 0) {
      Alert.alert("Atenção", "Informe uma taxa de juros válida.");
      return;
    }
    setSaving(true);
    try {
      const op = await api.createOperation({
        client_id: clienteId,
        client_name: clienteNome,
        cheques: payloadCheques,
        tipo_juros: tipoJuros,
        taxa: taxaNum,
        periodo_taxa: periodoTaxa,
        data_operacao: dataOperacaoISO,
        observacoes,
      });
      // reset
      setCheques([emptyCheque()]);
      setObservacoes("");
      setClienteNome("");
      setClienteId(null);
      setPreview(null);
      router.push(`/operacao/${op.id}`);
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha ao salvar.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          testID="nova-scroll"
        >
          <Text style={styles.title}>Nova Operação</Text>
          <Text style={styles.subtitle}>Calcule juros e líquido em tempo real</Text>

          {/* Cliente */}
          <View style={styles.card}>
            <Text style={styles.section}>CLIENTE</Text>
            <TouchableOpacity
              style={styles.clientRow}
              onPress={() => setShowClientPicker((v) => !v)}
              testID="select-cliente"
            >
              <Ionicons name="person-circle-outline" size={22} color={colors.textSecondary} />
              <TextInput
                style={styles.clientInput}
                value={clienteNome}
                onChangeText={(t) => {
                  setClienteNome(t);
                  setClienteId(null);
                }}
                placeholder="Nome do cliente (opcional)"
                placeholderTextColor={colors.textTertiary}
                testID="input-cliente-nome"
              />
              <Ionicons
                name={showClientPicker ? "chevron-up" : "chevron-down"}
                size={18}
                color={colors.textTertiary}
              />
            </TouchableOpacity>
            {showClientPicker && clientes.length > 0 && (
              <View style={styles.clientList}>
                {clientes.map((c) => (
                  <TouchableOpacity
                    key={c.id}
                    style={styles.clientItem}
                    onPress={() => {
                      setClienteNome(c.nome);
                      setClienteId(c.id);
                      setShowClientPicker(false);
                    }}
                    testID={`pick-cliente-${c.id}`}
                  >
                    <Text style={styles.clientName}>{c.nome}</Text>
                    {!!c.cpf && <Text style={styles.clientCpf}>{c.cpf}</Text>}
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>

          {/* Parâmetros */}
          <View style={styles.card}>
            <Text style={styles.section}>PARÂMETROS</Text>

            <Text style={styles.fieldLabel}>Tipo de juros</Text>
            <View style={styles.segmented}>
              <Segment
                active={tipoJuros === "simples"}
                onPress={() => setTipoJuros("simples")}
                label="Simples"
                testID="seg-simples"
              />
              <Segment
                active={tipoJuros === "composto"}
                onPress={() => setTipoJuros("composto")}
                label="Composto"
                testID="seg-composto"
              />
            </View>

            <View style={{ height: space.md }} />

            <Text style={styles.fieldLabel}>Período da taxa</Text>
            <View style={styles.segmented}>
              <Segment
                active={periodoTaxa === "mensal"}
                onPress={() => setPeriodoTaxa("mensal")}
                label="Mensal"
                testID="seg-mensal"
              />
              <Segment
                active={periodoTaxa === "diaria"}
                onPress={() => setPeriodoTaxa("diaria")}
                label="Diária"
                testID="seg-diaria"
              />
            </View>

            <View style={styles.rowFields}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>Taxa ({periodoTaxa === "mensal" ? "% a.m." : "% a.d."})</Text>
                <View style={styles.inputWrap}>
                  <TextInput
                    style={styles.input}
                    value={taxaText}
                    onChangeText={setTaxaText}
                    keyboardType="decimal-pad"
                    placeholder="5,00"
                    placeholderTextColor={colors.textTertiary}
                    testID="input-taxa"
                  />
                  <Text style={styles.suffix}>%</Text>
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>Data da operação</Text>
                <TextInput
                  style={[styles.input, { paddingRight: 12 }]}
                  value={dataOperacaoText}
                  onChangeText={(t) => setDataOperacaoText(formatDateInput(t))}
                  keyboardType="numeric"
                  placeholder="DD/MM/AAAA"
                  placeholderTextColor={colors.textTertiary}
                  testID="input-data-operacao"
                />
              </View>
            </View>
          </View>

          {/* Cheques */}
          <View style={styles.card}>
            <View style={styles.sectionRow}>
              <Text style={styles.section}>CHEQUES</Text>
              <TouchableOpacity onPress={addCheque} style={styles.addBtn} testID="add-cheque">
                <Ionicons name="add" size={16} color={colors.primary} />
                <Text style={styles.addBtnText}>Adicionar</Text>
              </TouchableOpacity>
            </View>

            {cheques.map((c, idx) => {
              const previewItem = preview?.cheques?.[idx];
              return (
                <View key={idx} style={styles.chequeBlock} testID={`cheque-${idx}`}>
                  <View style={styles.chequeHeader}>
                    <Text style={styles.chequeNum}>Cheque {idx + 1}</Text>
                    {cheques.length > 1 && (
                      <TouchableOpacity onPress={() => removeCheque(idx)} testID={`remove-cheque-${idx}`}>
                        <Ionicons name="trash-outline" size={16} color={colors.danger} />
                      </TouchableOpacity>
                    )}
                  </View>

                  <View style={styles.rowFields}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.miniLabel}>Valor</Text>
                      <View style={styles.inputWrap}>
                        <Text style={styles.prefix}>R$</Text>
                        <TextInput
                          style={[styles.input, { paddingLeft: 36, fontSize: 18 }]}
                          value={c.valorText}
                          onChangeText={(t) => updateCheque(idx, { valorText: formatCurrencyInput(t) })}
                          keyboardType="numeric"
                          placeholder="0,00"
                          placeholderTextColor={colors.textTertiary}
                          testID={`input-valor-${idx}`}
                        />
                      </View>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.miniLabel}>Vencimento</Text>
                      <TextInput
                        style={styles.input}
                        value={c.vencimentoText}
                        onChangeText={(t) => updateCheque(idx, { vencimentoText: formatDateInput(t) })}
                        keyboardType="numeric"
                        placeholder="DD/MM/AAAA"
                        placeholderTextColor={colors.textTertiary}
                        testID={`input-venc-${idx}`}
                      />
                    </View>
                  </View>

                  <View style={styles.rowFields}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.miniLabel}>Nº (opcional)</Text>
                      <TextInput
                        style={styles.input}
                        value={c.numero}
                        onChangeText={(t) => updateCheque(idx, { numero: t })}
                        placeholder="000123"
                        placeholderTextColor={colors.textTertiary}
                        testID={`input-numero-${idx}`}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.miniLabel}>Banco (opcional)</Text>
                      <TextInput
                        style={styles.input}
                        value={c.banco}
                        onChangeText={(t) => updateCheque(idx, { banco: t })}
                        placeholder="Itaú, BB, ..."
                        placeholderTextColor={colors.textTertiary}
                        testID={`input-banco-${idx}`}
                      />
                    </View>
                  </View>

                  {previewItem && (
                    <View style={styles.chequePreview}>
                      <Pill label="Dias" value={String(previewItem.dias ?? 0)} />
                      <Pill label="Juros" value={formatBRL(previewItem.juros ?? 0)} danger />
                      <Pill label="Líquido" value={formatBRL(previewItem.liquido ?? 0)} accent />
                    </View>
                  )}
                </View>
              );
            })}
          </View>

          {/* Observações */}
          <View style={styles.card}>
            <Text style={styles.section}>OBSERVAÇÕES</Text>
            <TextInput
              style={[styles.input, { minHeight: 60, textAlignVertical: "top" }]}
              value={observacoes}
              onChangeText={setObservacoes}
              placeholder="Notas internas (opcional)"
              placeholderTextColor={colors.textTertiary}
              multiline
              testID="input-observacoes"
            />
          </View>

          {/* spacer for fixed footer */}
          <View style={{ height: 220 }} />
        </ScrollView>

        {/* Footer: totals + save */}
        <View style={styles.footer}>
          <View style={styles.totals}>
            <View style={styles.totalCol}>
              <Text style={styles.totalLabel}>Bruto</Text>
              <Text style={styles.totalValue} testID="total-bruto">
                {formatBRL(preview?.total_bruto ?? 0)}
              </Text>
            </View>
            <View style={styles.totalCol}>
              <Text style={styles.totalLabel}>Juros</Text>
              <Text style={[styles.totalValue, { color: colors.danger }]} testID="total-juros">
                {formatBRL(preview?.total_juros ?? 0)}
              </Text>
            </View>
            <View style={styles.totalCol}>
              <Text style={styles.totalLabel}>Líquido</Text>
              <Text style={[styles.totalValue, { color: colors.primary }]} testID="total-liquido">
                {formatBRL(preview?.total_liquido ?? 0)}
              </Text>
            </View>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaText}>
              {preview ? `${preview.cheques.length} cheque(s) · ${preview.dias_medio} dias médios` : "Preencha os campos"}
            </Text>
            {calculating && <ActivityIndicator size="small" color={colors.primary} />}
          </View>
          <TouchableOpacity
            style={[styles.saveBtn, (saving || !preview) && { opacity: 0.5 }]}
            disabled={saving || !preview}
            onPress={onSave}
            testID="btn-salvar"
          >
            {saving ? (
              <ActivityIndicator color="#0a0a0a" />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={20} color="#0a0a0a" />
                <Text style={styles.saveBtnText}>Salvar Operação</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Segment({
  active,
  onPress,
  label,
  testID,
}: {
  active: boolean;
  onPress: () => void;
  label: string;
  testID?: string;
}) {
  return (
    <TouchableOpacity
      style={[styles.segment, active && styles.segmentActive]}
      onPress={onPress}
      testID={testID}
    >
      <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function Pill({
  label,
  value,
  accent,
  danger,
}: {
  label: string;
  value: string;
  accent?: boolean;
  danger?: boolean;
}) {
  const color = accent ? colors.primary : danger ? colors.danger : colors.textPrimary;
  return (
    <View style={styles.pill}>
      <Text style={styles.pillLabel}>{label}</Text>
      <Text style={[styles.pillValue, { color }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: space.lg, paddingBottom: 0 },
  title: { color: colors.textPrimary, fontSize: 28, fontWeight: "700", letterSpacing: -0.5 },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: 4, marginBottom: space.lg },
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
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: space.md },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: "rgba(16,185,129,0.12)",
    borderRadius: radius.pill,
  },
  addBtnText: { color: colors.primary, fontSize: 12, fontWeight: "700" },
  fieldLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    marginBottom: 6,
    fontWeight: "500",
  },
  miniLabel: {
    color: colors.textTertiary,
    fontSize: 11,
    marginBottom: 4,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  segmented: {
    flexDirection: "row",
    backgroundColor: colors.inputBg,
    borderRadius: radius.md,
    padding: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  segment: { flex: 1, paddingVertical: 10, alignItems: "center", borderRadius: radius.sm },
  segmentActive: { backgroundColor: colors.primary },
  segmentText: { color: colors.textSecondary, fontSize: 13, fontWeight: "600" },
  segmentTextActive: { color: "#0a0a0a" },
  rowFields: { flexDirection: "row", gap: space.md, marginTop: space.md },
  inputWrap: { position: "relative", justifyContent: "center" },
  input: {
    backgroundColor: colors.inputBg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 12,
    color: colors.textPrimary,
    fontSize: 15,
    fontFamily: "monospace",
  },
  prefix: {
    position: "absolute",
    left: 12,
    color: colors.textTertiary,
    fontSize: 14,
    fontWeight: "600",
    zIndex: 1,
  },
  suffix: {
    position: "absolute",
    right: 12,
    color: colors.textTertiary,
    fontSize: 14,
    fontWeight: "600",
  },
  clientRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: colors.inputBg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  clientInput: { flex: 1, color: colors.textPrimary, fontSize: 15 },
  clientList: {
    marginTop: space.sm,
    backgroundColor: colors.inputBg,
    borderRadius: radius.md,
    borderColor: colors.border,
    borderWidth: 1,
    maxHeight: 220,
  },
  clientItem: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  clientName: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  clientCpf: { color: colors.textTertiary, fontSize: 12, fontFamily: "monospace", marginTop: 2 },
  chequeBlock: {
    backgroundColor: colors.inputBg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: space.md,
    marginBottom: space.md,
  },
  chequeHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  chequeNum: { color: colors.textSecondary, fontSize: 12, fontWeight: "700", letterSpacing: 0.5 },
  chequePreview: {
    flexDirection: "row",
    gap: space.sm,
    marginTop: space.md,
  },
  pill: {
    flex: 1,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillLabel: { color: colors.textTertiary, fontSize: 9, letterSpacing: 1, textTransform: "uppercase" },
  pillValue: { fontFamily: "monospace", fontSize: 13, fontWeight: "700", marginTop: 2 },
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
  totals: { flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
  totalCol: { flex: 1 },
  totalLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1.2, textTransform: "uppercase" },
  totalValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 15, fontWeight: "700", marginTop: 2 },
  metaRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: space.md },
  metaText: { color: colors.textTertiary, fontSize: 11 },
  saveBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  saveBtnText: { color: "#0a0a0a", fontSize: 15, fontWeight: "700", letterSpacing: 0.3 },
});
