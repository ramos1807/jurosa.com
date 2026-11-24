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
  FlatList,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { api, Emprestimo, Client } from "@/src/lib/api";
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

export default function EmprestimosScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ new?: string }>();
  const [list, setList] = useState<Emprestimo[]>([]);
  const [showNew, setShowNew] = useState(params.new === "1");

  const load = useCallback(async () => {
    try {
      const l = await api.listEmprestimos();
      setList(l);
    } catch (e) {
      console.warn(e);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const totalPrincipal = list.reduce((s, e) => s + e.valor_principal, 0);
  const totalAberto = list.filter((e) => e.status === "aberto").reduce((s, e) => s + e.valor_total, 0);

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      {showNew ? (
        <NovoEmprestimoForm
          onCancel={() => setShowNew(false)}
          onSaved={async () => {
            setShowNew(false);
            await load();
          }}
        />
      ) : (
        <>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Empréstimos</Text>
              <Text style={styles.subtitle}>{list.length} cadastrados</Text>
            </View>
            <TouchableOpacity style={styles.addFab} onPress={() => setShowNew(true)} testID="btn-novo-emprestimo">
              <Ionicons name="add" size={22} color="#0a0a0a" />
            </TouchableOpacity>
          </View>

          <View style={styles.summary}>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>Capital emprestado</Text>
              <Text style={styles.summaryValue}>{formatBRL(totalPrincipal)}</Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>A receber (aberto)</Text>
              <Text style={[styles.summaryValue, { color: colors.warning }]}>{formatBRL(totalAberto)}</Text>
            </View>
          </View>

          <FlatList
            data={list}
            keyExtractor={(it) => it.id}
            contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
            ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
            ListEmptyComponent={
              <View style={styles.empty}>
                <Ionicons name="cash-outline" size={48} color={colors.textTertiary} />
                <Text style={styles.emptyText}>Nenhum empréstimo ainda</Text>
                <Text style={styles.emptyHint}>Toque em + para criar</Text>
              </View>
            }
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.card}
                onPress={() => router.push(`/emprestimo/${item.id}`)}
                testID={`emp-${item.id}`}
              >
                <View style={styles.cardTop}>
                  <Text style={styles.cardClient}>{item.client_name || "Sem cliente"}</Text>
                  <View
                    style={[
                      styles.badge,
                      item.status === "aberto" ? styles.badgeWarn : styles.badgeOk,
                    ]}
                  >
                    <Text
                      style={[
                        styles.badgeText,
                        item.status === "aberto" ? { color: colors.warning } : { color: colors.primary },
                      ]}
                    >
                      {item.status.toUpperCase()}
                    </Text>
                  </View>
                </View>
                <Text style={styles.cardDate}>
                  Empréstimo {isoToBrDate(item.data_emprestimo)} · Venc {isoToBrDate(item.data_vencimento)} · {item.prazo_dias}d
                </Text>
                <View style={styles.cardRow}>
                  <View style={styles.cardCol}>
                    <Text style={styles.colLabel}>Principal</Text>
                    <Text style={styles.colValue}>{formatBRL(item.valor_principal)}</Text>
                  </View>
                  <View style={styles.cardCol}>
                    <Text style={styles.colLabel}>Juros</Text>
                    <Text style={[styles.colValue, { color: colors.primary }]}>
                      {formatBRL(item.juros_total)}
                    </Text>
                  </View>
                  <View style={styles.cardCol}>
                    <Text style={styles.colLabel}>Total</Text>
                    <Text style={[styles.colValue, { color: colors.textPrimary }]}>
                      {formatBRL(item.valor_total)}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>
            )}
          />
        </>
      )}
    </SafeAreaView>
  );
}

function NovoEmprestimoForm({ onCancel, onSaved }: { onCancel: () => void; onSaved: () => void }) {
  const [clientes, setClientes] = useState<Client[]>([]);
  const [showPicker, setShowPicker] = useState(false);
  const [clientName, setClientName] = useState("");
  const [clientId, setClientId] = useState<string | null>(null);

  const [valorText, setValorText] = useState("");
  const [taxaText, setTaxaText] = useState("");
  const [tipoJuros, setTipoJuros] = useState<"simples" | "composto">("simples");
  const [periodoTaxa, setPeriodoTaxa] = useState<"mensal" | "diaria">("mensal");
  const [prazoText, setPrazoText] = useState("30");
  const [dataText, setDataText] = useState(isoToBrDate(todayISO()));
  const [vencText, setVencText] = useState("");
  const [despesaText, setDespesaText] = useState("");
  const [obs, setObs] = useState("");

  const [preview, setPreview] = useState<{
    valor_principal: number;
    juros_total: number;
    valor_total: number;
    data_vencimento: string;
    prazo_dias: number;
  } | null>(null);
  const [calc, setCalc] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.listClients().then(setClientes).catch(() => {});
  }, []);

  // Normaliza string: remove acentos + lowercase + trim
  const normalize = (s: string) =>
    (s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();

  // Filtro em tempo real (igual ao da troca de cheques)
  const clientesFiltrados = useMemo(() => {
    const q = normalize(clientName);
    if (!q) return clientes;
    return clientes.filter((c) => {
      const nome = normalize(c.nome);
      const cpf = (c.cpf || "").replace(/\D/g, "");
      const tel = (c.telefone || "").replace(/\D/g, "");
      const qDigits = q.replace(/\D/g, "");
      return (
        nome.includes(q) ||
        (qDigits && (cpf.includes(qDigits) || tel.includes(qDigits)))
      );
    });
  }, [clientName, clientes]);

  const valor = useMemo(() => parseBRL(valorText), [valorText]);
  const taxa = useMemo(() => {
    const n = parseFloat(taxaText.replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  }, [taxaText]);
  const prazo = useMemo(() => parseInt(prazoText || "0", 10), [prazoText]);
  const despesa = useMemo(() => parseBRL(despesaText), [despesaText]);
  const dataISO = useMemo(() => brDateToISO(dataText) ?? todayISO(), [dataText]);

  // Calcula vencimento automaticamente quando prazo ou data mudam
  useEffect(() => {
    if (prazo > 0) {
      const base = new Date(`${dataISO}T00:00:00`);
      base.setDate(base.getDate() + prazo);
      const iso = base.toISOString().slice(0, 10);
      const br = isoToBrDate(iso);
      if (br !== vencText) setVencText(br);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prazo, dataISO]);

  // Quando o usuário edita o vencimento manualmente, recalcula o prazo
  const handleVencChange = (raw: string) => {
    const t = formatDateInput(raw);
    setVencText(t);
    const isoV = brDateToISO(t);
    if (!isoV) return;
    const base = new Date(`${dataISO}T00:00:00`);
    const v = new Date(`${isoV}T00:00:00`);
    const diff = Math.round((v.getTime() - base.getTime()) / 86400000);
    if (diff > 0 && diff !== prazo) setPrazoText(String(diff));
  };

  useEffect(() => {
    if (!valor || !taxa || !prazo) {
      setPreview(null);
      return;
    }
    setCalc(true);
    const t = setTimeout(async () => {
      try {
        const res = await api.calcEmprestimo({
          valor_principal: valor,
          taxa,
          periodo_taxa: periodoTaxa,
          tipo_juros: tipoJuros,
          prazo_dias: prazo,
          data_emprestimo: dataISO,
        });
        setPreview(res);
      } catch (e) {
        console.warn(e);
      } finally {
        setCalc(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [valor, taxa, prazo, periodoTaxa, tipoJuros, dataISO]);

  const onSave = async () => {
    if (!valor || !taxa || !prazo) {
      Alert.alert("Atenção", "Preencha valor, taxa e prazo.");
      return;
    }
    setSaving(true);
    try {
      await api.createEmprestimo({
        client_id: clientId,
        client_name: clientName,
        valor_principal: valor,
        taxa,
        periodo_taxa: periodoTaxa,
        tipo_juros: tipoJuros,
        prazo_dias: prazo,
        data_emprestimo: dataISO,
        despesa,
        observacoes: obs,
      });
      onSaved();
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, justifyContent: "flex-end" }}>
      <View style={styles.formHeader}>
        <TouchableOpacity onPress={onCancel} testID="emp-cancel">
          <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.formTitle}>Novo Empréstimo</Text>
        <View style={{ width: 24 }} />
      </View>

      <KeyboardAwareScrollView
        contentContainerStyle={{ padding: space.lg, paddingBottom: 140 }}
        keyboardShouldPersistTaps="handled"
        bottomOffset={110}
        testID="emp-form-scroll"
      >
        {/* Cliente com autocomplete + filtro em tempo real */}
        <View style={styles.card}>
          <Text style={styles.section}>CLIENTE</Text>
          <View style={styles.clientRow}>
            <Ionicons name="person-circle-outline" size={22} color={colors.textSecondary} />
            <TextInput
              style={styles.clientInput}
              value={clientName}
              onChangeText={(t) => {
                setClientName(t);
                setClientId(null);
                setShowPicker(true);
              }}
              onFocus={() => setShowPicker(true)}
              placeholder="Digite o nome do cliente..."
              placeholderTextColor={colors.textTertiary}
              autoCorrect={false}
              autoCapitalize="words"
              testID="emp-cliente"
            />
            <TouchableOpacity
              onPress={() => setShowPicker((v) => !v)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name={showPicker ? "chevron-up" : "chevron-down"} size={18} color={colors.textTertiary} />
            </TouchableOpacity>
          </View>
          {showPicker && (
            <View style={styles.clientList}>
              {clientesFiltrados.length === 0 ? (
                <Text style={styles.clientEmpty}>
                  Nenhum cliente encontrado com &quot;{clientName}&quot;. Continue digitando para cadastrar um novo.
                </Text>
              ) : (
                <>
                  <Text style={styles.clientCount}>
                    {clientesFiltrados.length} cliente(s)
                    {clientName.trim() ? ` · filtro: "${clientName}"` : ""}
                  </Text>
                  {clientesFiltrados.slice(0, 8).map((c) => (
                    <TouchableOpacity
                      key={c.id}
                      style={styles.clientItem}
                      onPress={() => {
                        setClientName(c.nome);
                        setClientId(c.id);
                        setShowPicker(false);
                      }}
                      testID={`emp-pick-${c.id}`}
                    >
                      <View style={styles.clientItemAvatar}>
                        <Text style={styles.clientItemAvatarText}>
                          {(c.nome || "?").charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.clientName}>{c.nome}</Text>
                        {(c.cpf || c.telefone) && (
                          <Text style={styles.clientCpf}>
                            {[c.cpf, c.telefone].filter(Boolean).join(" · ")}
                          </Text>
                        )}
                      </View>
                      <Ionicons name="checkmark-circle-outline" size={18} color={colors.textTertiary} />
                    </TouchableOpacity>
                  ))}
                </>
              )}
            </View>
          )}
        </View>

        {/* Valor + Prazo */}
        <View style={styles.card}>
          <Text style={styles.section}>VALOR E PRAZO</Text>
          <Text style={styles.fieldLabel}>Valor do empréstimo</Text>
          <View style={styles.inputWrap}>
            <Text style={styles.prefix}>R$</Text>
            <TextInput
              style={[styles.input, { paddingLeft: 36, fontSize: 20 }]}
              value={valorText}
              onChangeText={(t) => setValorText(formatCurrencyInput(t))}
              keyboardType="numeric"
              placeholder="0,00"
              placeholderTextColor={colors.textTertiary}
              testID="emp-valor"
            />
          </View>

          <View style={styles.rowFields}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Data do empréstimo</Text>
              <TextInput
                style={styles.input}
                value={dataText}
                onChangeText={(t) => setDataText(formatDateInput(t))}
                keyboardType="numeric"
                placeholder="DD/MM/AAAA"
                placeholderTextColor={colors.textTertiary}
                testID="emp-data"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Prazo (dias)</Text>
              <TextInput
                style={styles.input}
                value={prazoText}
                onChangeText={(t) => setPrazoText(t.replace(/\D/g, ""))}
                keyboardType="numeric"
                placeholder="30"
                placeholderTextColor={colors.textTertiary}
                testID="emp-prazo"
              />
            </View>
          </View>
          <Text style={[styles.fieldLabel, { marginTop: space.md }]}>
            Vencimento (você pode digitar manualmente)
          </Text>
          <TextInput
            style={styles.input}
            value={vencText}
            onChangeText={handleVencChange}
            keyboardType="numeric"
            placeholder="DD/MM/AAAA"
            placeholderTextColor={colors.textTertiary}
            testID="emp-vencimento"
          />
        </View>

        {/* Juros */}
        <View style={styles.card}>
          <Text style={styles.section}>JUROS</Text>
          <Text style={styles.fieldLabel}>Tipo</Text>
          <View style={styles.segmented}>
            <Seg active={tipoJuros === "simples"} onPress={() => setTipoJuros("simples")} label="Simples" />
            <Seg active={tipoJuros === "composto"} onPress={() => setTipoJuros("composto")} label="Composto" />
          </View>
          <View style={{ height: space.md }} />
          <Text style={styles.fieldLabel}>Período</Text>
          <View style={styles.segmented}>
            <Seg active={periodoTaxa === "mensal"} onPress={() => setPeriodoTaxa("mensal")} label="Mensal" />
            <Seg active={periodoTaxa === "diaria"} onPress={() => setPeriodoTaxa("diaria")} label="Diária" />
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
                  testID="emp-taxa"
                />
                <Text style={styles.suffix}>%</Text>
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Despesa (opc)</Text>
              <View style={styles.inputWrap}>
                <Text style={styles.prefix}>R$</Text>
                <TextInput
                  style={[styles.input, { paddingLeft: 36 }]}
                  value={despesaText}
                  onChangeText={(t) => setDespesaText(formatCurrencyInput(t))}
                  keyboardType="numeric"
                  placeholder="0,00"
                  placeholderTextColor={colors.textTertiary}
                />
              </View>
            </View>
          </View>
        </View>

        {/* Preview */}
        {preview && (
          <View style={styles.resumeCard}>
            <Text style={styles.resumeTitle}>SIMULAÇÃO</Text>
            <View style={styles.resumeRow}>
              <Text style={styles.resumeLabel}>Valor sem juros</Text>
              <Text style={styles.resumeValue}>{formatBRL(preview.valor_principal)}</Text>
            </View>
            <View style={styles.resumeRow}>
              <Text style={styles.resumeLabel}>Juros ({preview.prazo_dias} dias)</Text>
              <Text style={[styles.resumeValue, { color: colors.primary }]}>
                + {formatBRL(preview.juros_total)}
              </Text>
            </View>
            <View style={styles.resumeDivider} />
            <Text style={[styles.resumeLabel, { color: colors.textPrimary, fontWeight: "700" }]}>
              Valor a receber no vencimento (com juros)
            </Text>
            <Text style={styles.resumeBigValue}>{formatBRL(preview.valor_total)}</Text>
            <Text style={styles.resumeMeta}>Vence em {isoToBrDate(preview.data_vencimento)}</Text>
          </View>
        )}

        <View style={styles.card}>
          <Text style={styles.section}>OBSERVAÇÕES</Text>
          <TextInput
            style={[styles.input, { minHeight: 60, textAlignVertical: "top" }]}
            value={obs}
            onChangeText={setObs}
            placeholder="Notas internas (opcional)"
            placeholderTextColor={colors.textTertiary}
            multiline
          />
        </View>
      </KeyboardAwareScrollView>

      <View style={styles.footer}>
        {calc && <ActivityIndicator size="small" color={colors.primary} style={{ marginBottom: 6 }} />}
        <TouchableOpacity
          style={[styles.saveBtn, (saving || !preview) && { opacity: 0.5 }]}
          disabled={saving || !preview}
          onPress={onSave}
          testID="emp-salvar"
        >
          {saving ? (
            <ActivityIndicator color="#0a0a0a" />
          ) : (
            <>
              <Ionicons name="checkmark-circle" size={20} color="#0a0a0a" />
              <Text style={styles.saveBtnText}>Salvar Empréstimo</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

function Seg({ active, onPress, label }: { active: boolean; onPress: () => void; label: string }) {
  return (
    <TouchableOpacity style={[styles.segment, active && styles.segmentActive]} onPress={onPress}>
      <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { padding: space.lg, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { color: colors.textPrimary, fontSize: 28, fontWeight: "700", letterSpacing: -0.5 },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: 4 },
  addFab: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  summary: {
    marginHorizontal: space.lg,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    flexDirection: "row",
    padding: space.lg,
  },
  summaryCell: { flex: 1 },
  summaryDivider: { width: 1, backgroundColor: colors.border, marginHorizontal: space.md },
  summaryLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
  summaryValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 14, fontWeight: "700", marginTop: 4 },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.md,
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardClient: { color: colors.textPrimary, fontSize: 15, fontWeight: "600" },
  cardDate: { color: colors.textTertiary, fontSize: 11, fontFamily: "monospace", marginTop: 4, marginBottom: 10 },
  cardRow: { flexDirection: "row", gap: space.sm },
  cardCol: { flex: 1 },
  colLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
  colValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 11, fontWeight: "700", marginTop: 2 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.sm, borderWidth: 1 },
  badgeText: { fontSize: 10, fontWeight: "700", letterSpacing: 0.5 },
  badgeWarn: { backgroundColor: "rgba(245,158,11,0.12)", borderColor: "rgba(245,158,11,0.25)" },
  badgeOk: { backgroundColor: "rgba(16,185,129,0.12)", borderColor: "rgba(16,185,129,0.25)" },
  empty: { alignItems: "center", marginTop: 80, gap: 8 },
  emptyText: { color: colors.textSecondary, fontSize: 14, fontWeight: "600", marginTop: 8 },
  emptyHint: { color: colors.textTertiary, fontSize: 12 },

  formHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: space.md,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  formTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: "700" },
  section: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1.5, fontWeight: "700", marginBottom: space.md },
  fieldLabel: { color: colors.textSecondary, fontSize: 12, marginBottom: 6, fontWeight: "500" },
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
  prefix: { position: "absolute", left: 12, color: colors.textTertiary, fontSize: 14, fontWeight: "600", zIndex: 1 },
  suffix: { position: "absolute", right: 12, color: colors.textTertiary, fontSize: 14, fontWeight: "600" },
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
    maxHeight: 200,
  },
  clientItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  clientItemAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "rgba(16,185,129,0.12)",
    borderColor: "rgba(16,185,129,0.25)",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  clientItemAvatarText: { color: colors.primary, fontSize: 12, fontWeight: "700" },
  clientName: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  clientCpf: { color: colors.textTertiary, fontSize: 11, marginTop: 2 },
  clientEmpty: {
    color: colors.textTertiary,
    fontSize: 12,
    padding: 12,
    fontStyle: "italic",
  },
  clientCount: {
    color: colors.primary,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.5,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 4,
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
  resumeCard: {
    backgroundColor: colors.surface,
    borderColor: "rgba(16,185,129,0.4)",
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    marginBottom: space.md,
  },
  resumeTitle: { color: colors.primary, fontSize: 11, letterSpacing: 1.5, fontWeight: "700", marginBottom: space.md },
  resumeRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 6 },
  resumeLabel: { color: colors.textSecondary, fontSize: 13, flex: 1 },
  resumeValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 14, fontWeight: "700" },
  resumeDivider: { height: 1, backgroundColor: colors.border, marginVertical: space.sm },
  resumeBigValue: { color: colors.primary, fontFamily: "monospace", fontSize: 22, fontWeight: "700", marginTop: 6 },
  resumeMeta: { color: colors.textTertiary, fontSize: 11, marginTop: 6 },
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
