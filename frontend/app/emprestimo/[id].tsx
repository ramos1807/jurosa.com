import { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Share,
  Modal,
  KeyboardAvoidingView,
  Platform,
  TextInput,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { api, Emprestimo } from "@/src/lib/api";
import {
  brDateToISO,
  formatBRL,
  formatCurrencyInput,
  formatDateInput,
  isoToBrDate,
  parseBRL,
} from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

export default function EmprestimoDetalhe() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [emp, setEmp] = useState<Emprestimo | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [showRecJuros, setShowRecJuros] = useState(false);
  const [recValor, setRecValor] = useState("");
  const [recSaving, setRecSaving] = useState(false);
  const [showAmort, setShowAmort] = useState(false);
  const [amortValor, setAmortValor] = useState("");
  const [amortSaving, setAmortSaving] = useState(false);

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

  const toggleStatus = async () => {
    if (!emp) return;
    if (emp.status === "aberto") {
      const jurosPago = emp.juros_pago || 0;
      const jurosRestante = Math.max(0, jurosUsadoHoje.juros - jurosPago);
      const totalAReceber = emp.valor_principal + jurosRestante;
      const jurosDetalhe = jurosPago > 0
        ? `Juros proporcional (${jurosUsadoHoje.dias}d): ${formatBRL(jurosUsadoHoje.juros)}\nJá pago: ${formatBRL(jurosPago)}\nJuros a pagar agora: ${formatBRL(jurosRestante)}`
        : `Juros proporcional: ${formatBRL(jurosUsadoHoje.juros)}`;
      Alert.alert(
        "Quitar empréstimo?",
        `Cliente usou o dinheiro por ${jurosUsadoHoje.dias} dia(s).\n\nCapital: ${formatBRL(emp.valor_principal)}\n${jurosDetalhe}\n──────────────\nTotal a receber agora: ${formatBRL(totalAReceber)}\n\nConfirmar quitação?`,
        [
          { text: "Cancelar", style: "cancel" },
          {
            text: "Quitar",
            onPress: async () => {
              setActing(true);
              try {
                const next = await api.quitarEmprestimo(emp.id);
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
    } else {
      setActing(true);
      try {
        const next = await api.reabrirEmprestimo(emp.id);
        setEmp(next);
      } catch (e: any) {
        Alert.alert("Erro", e?.message ?? "Falha");
      } finally {
        setActing(false);
      }
    }
  };

  const [showEdit, setShowEdit] = useState(false);
  const [eValor, setEValor] = useState("");
  const [eTaxa, setETaxa] = useState("");
  const [ePrazo, setEPrazo] = useState("");
  const [eDataEmp, setEDataEmp] = useState("");
  const [eDataVenc, setEDataVenc] = useState("");
  const [eSaving, setESaving] = useState(false);
  const openEdit = () => {
    if (!emp) return;
    setEValor(formatCurrencyInput(String(Math.round(emp.valor_principal * 100))));
    setETaxa(emp.taxa.toFixed(2).replace(".", ","));
    setEPrazo(String(emp.prazo_dias));
    setEDataEmp(isoToBrDate(emp.data_emprestimo));
    setEDataVenc(isoToBrDate(emp.data_vencimento));
    setShowEdit(true);
  };
  const saveEdit = async () => {
    if (!emp) return;
    const body: any = {};
    const v = parseBRL(eValor); if (v) body.valor_principal = v;
    const t = parseFloat(eTaxa.replace(",", ".")); if (Number.isFinite(t)) body.taxa = t;
    const p = parseInt(ePrazo, 10); if (Number.isFinite(p)) body.prazo_dias = p;
    const de = brDateToISO(eDataEmp); if (de) body.data_emprestimo = de;
    const dv = brDateToISO(eDataVenc); if (dv) body.data_vencimento = dv;
    setESaving(true);
    try {
      const next = await api.editEmprestimo(emp.id, body);
      setEmp(next);
      setShowEdit(false);
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally { setESaving(false); }
  };

  const onReceberJuros = () => {
    if (!emp) return;
    // Abre o modal pré-preenchendo com o juros AINDA devido (descontando o que já foi pago)
    const jurosRestante = Math.max(0, jurosUsadoHoje.juros - (emp.juros_pago || 0));
    setRecValor(jurosRestante.toFixed(2).replace(".", ","));
    setShowRecJuros(true);
  };

  const onAmortizar = () => {
    if (!emp) return;
    setAmortValor("");
    setShowAmort(true);
  };

  const confirmarAmortizar = async () => {
    if (!emp) return;
    const valorNum = parseBRL(amortValor);
    if (!valorNum || valorNum <= 0) {
      Alert.alert("Atenção", "Informe um valor maior que zero.");
      return;
    }
    if (valorNum > (emp.valor_principal || 0) + 0.01) {
      Alert.alert("Valor inválido", `Não pode ser maior que o principal atual (${formatBRL(emp.valor_principal || 0)}).`);
      return;
    }
    setAmortSaving(true);
    try {
      const next = await api.amortizarEmprestimo(emp.id, valorNum);
      setEmp(next);
      setShowAmort(false);
      setAmortValor("");
      const sobra = (emp.valor_principal || 0) - valorNum;
      if (sobra <= 0) {
        Alert.alert("Quitado!", "Cliente pagou todo o capital. Empréstimo encerrado.");
      } else {
        Alert.alert("Amortização registrada", `Capital restante: ${formatBRL(sobra)}.\nJuros novo do período: recalculado sobre o novo principal.`);
      }
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally {
      setAmortSaving(false);
    }
  };

  const confirmarReceberJuros = async () => {
    if (!emp) return;
    const valorNum = parseBRL(recValor);
    if (!valorNum || valorNum <= 0) {
      Alert.alert("Atenção", "Informe um valor maior que zero.");
      return;
    }
    setRecSaving(true);
    try {
      const next = await api.receberJurosEmprestimo(emp.id, undefined, valorNum);
      setEmp(next);
      setShowRecJuros(false);
      setRecValor("");
      // Mostra info do que aconteceu
      const restante = jurosUsadoHoje.juros - valorNum;
      if (Math.abs(restante) < 0.01) {
        Alert.alert("Recebimento integral", "Empréstimo rolado por mais um período completo.");
      } else if (restante > 0) {
        Alert.alert(
          "Recebimento parcial",
          `Recebido R$ ${valorNum.toFixed(2).replace(".", ",")}.\nFaltam R$ ${restante.toFixed(2).replace(".", ",")} (≈ ${(restante / (jurosUsadoHoje.juros / Math.max(jurosUsadoHoje.dias, 1))).toFixed(1)} dias) que continuam como saldo devedor.`,
        );
      } else {
        Alert.alert(
          "Pagamento antecipado",
          `Cliente adiantou R$ ${Math.abs(restante).toFixed(2).replace(".", ",")} além do devido. Vencimento foi pro futuro.`,
        );
      }
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally {
      setRecSaving(false);
    }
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

  // Calcula juros proporcional aos dias REAIS desde data_emprestimo até hoje.
  // Para taxa mensal: divide por 30 (juros diário). Para diária: usa direto.
  const jurosUsadoHoje = useMemo(() => {
    if (!emp || emp.status !== "aberto") return { dias: 0, juros: 0, dias_restantes: 0, juros_restante: 0 };
    const inicio = new Date(`${emp.data_emprestimo}T00:00:00`);
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const dias = Math.max(1, Math.round((hoje.getTime() - inicio.getTime()) / 86400000));
    const i = emp.taxa / 100;
    let juros = 0;
    if (emp.periodo_taxa === "mensal") {
      if (emp.tipo_juros === "simples") juros = emp.valor_principal * i * (dias / 30);
      else juros = emp.valor_principal * (Math.pow(1 + i, dias / 30) - 1);
    } else {
      if (emp.tipo_juros === "simples") juros = emp.valor_principal * i * dias;
      else juros = emp.valor_principal * (Math.pow(1 + i, dias) - 1);
    }
    juros = Math.round(juros * 100) / 100;
    // Juros restantes (descontando o que o cliente já pagou em juros parciais)
    const juros_pago = emp.juros_pago || 0;
    const juros_restante = Math.max(0, Math.round((juros - juros_pago) * 100) / 100);
    // Dias efetivos em aberto = juros restante ÷ juros por dia
    const juros_por_dia = dias > 0 ? juros / dias : 0;
    const dias_restantes = juros_por_dia > 0 ? Math.max(0, Math.round(juros_restante / juros_por_dia)) : dias;
    return { dias, juros, dias_restantes, juros_restante };
  }, [emp]);

  // Calcula juros de mora (atraso) + total a receber HOJE
  const totalComJuros = useMemo(() => {
    if (!emp || emp.status !== "aberto") {
      return { juros_atraso: 0, juros_hoje: emp?.juros_total ?? 0, valor_com_juros: emp?.valor_total ?? 0, dias_atraso: 0 };
    }
    const venc = new Date(`${emp.data_vencimento}T00:00:00`);
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const dias_atraso = Math.max(0, Math.round((hoje.getTime() - venc.getTime()) / 86400000));
    const i = emp.taxa / 100;
    let juros_atraso = 0;
    if (dias_atraso > 0) {
      if (emp.periodo_taxa === "mensal") {
        if (emp.tipo_juros === "simples") juros_atraso = emp.valor_principal * i * (dias_atraso / 30);
        else juros_atraso = emp.valor_principal * (Math.pow(1 + i, dias_atraso / 30) - 1);
      } else {
        if (emp.tipo_juros === "simples") juros_atraso = emp.valor_principal * i * dias_atraso;
        else juros_atraso = emp.valor_principal * (Math.pow(1 + i, dias_atraso) - 1);
      }
    }
    juros_atraso = Math.round(juros_atraso * 100) / 100;
    // juros_hoje = juros do período + mora de atraso − juros_pago (pagamento parcial reduz o saldo)
    const juros_hoje_raw = emp.juros_total + juros_atraso - (emp.juros_pago || 0);
    const juros_hoje = Math.round(Math.max(0, juros_hoje_raw) * 100) / 100;
    const valor_com_juros = Math.round((emp.valor_principal + juros_hoje) * 100) / 100;
    return { juros_atraso, juros_hoje, valor_com_juros, dias_atraso };
  }, [emp]);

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
          <TouchableOpacity onPress={openEdit} style={styles.iconBtn} testID="btn-edit-emp">
            <Ionicons name="create-outline" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={onShare} style={styles.iconBtn} testID="btn-share-emp">
            <Ionicons name="share-outline" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl }}>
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
            {formatBRL(isOpen ? totalComJuros.valor_com_juros : emp.valor_total)}
          </Text>
          <View style={styles.heroRow}>
            <View>
              <Text style={styles.heroLabel}>Principal</Text>
              <Text style={styles.heroSmall}>{formatBRL(emp.valor_principal)}</Text>
            </View>
            <View>
              <Text style={styles.heroLabel}>Juros hoje</Text>
              <Text style={[styles.heroSmall, { color: colors.primary }]}>{formatBRL(isOpen ? totalComJuros.juros_hoje : emp.juros_total)}</Text>
            </View>
            <View>
              <Text style={styles.heroLabel}>Prazo</Text>
              <Text style={styles.heroSmall}>{emp.prazo_dias}d</Text>
            </View>
          </View>
          {isOpen && totalComJuros.juros_atraso > 0 && (() => {
            // Mora pendente = parte do juros de mora que ainda não foi pago.
            // Como pagamentos parciais cobrem primeiro o juros do período e só depois a mora,
            // mora_pendente = max(0, (juros_periodo + mora) − pago), capped na mora total.
            const jurosPeriodo = emp.juros_total || 0;
            const mora = totalComJuros.juros_atraso;
            const pago = emp.juros_pago || 0;
            const restanteTotal = Math.max(0, (jurosPeriodo + mora) - pago);
            const moraPendente = Math.min(restanteTotal, mora);
            if (moraPendente <= 0.01) return null;
            const diasMoraPendente = mora > 0 ? Math.round((moraPendente / mora) * totalComJuros.dias_atraso) : totalComJuros.dias_atraso;
            return (
              <View style={{ marginTop: 10, padding: 8, borderRadius: 8, backgroundColor: "rgba(239,68,68,0.08)", borderColor: "rgba(239,68,68,0.25)", borderWidth: 1 }}>
                <Text style={{ color: colors.danger, fontSize: 11, fontWeight: "700" }}>
                  ⚠️ {diasMoraPendente} dia(s) de mora pendente · {formatBRL(moraPendente)}
                </Text>
                {pago > 0 && (
                  <Text style={{ color: colors.textTertiary, fontSize: 10, marginTop: 2 }}>
                    Total de mora: {formatBRL(mora)} ({totalComJuros.dias_atraso} dias vencidos) − {formatBRL(Math.max(0, pago - jurosPeriodo))} já pago
                  </Text>
                )}
              </View>
            );
          })()}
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
                            const updated = await api.deletePagamentoEmprestimo(emp.id, i);
                            setEmp(updated as any);
                          } catch (e: any) {
                            Alert.alert("Erro", e?.message ?? "Falha ao apagar recebimento");
                          }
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

        {isOpen && (
          <View style={[styles.card, { borderColor: "rgba(245,158,11,0.4)" }]}>
            <Text style={[styles.section, { color: colors.warning }]}>
              JUROS A RECEBER HOJE
            </Text>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" }}>
              <View>
                <Text style={styles.heroLabel}>Dias usados</Text>
                <Text style={{ color: colors.textPrimary, fontFamily: "monospace", fontSize: 18, fontWeight: "700", marginTop: 2 }}>
                  {jurosUsadoHoje.dias_restantes} {jurosUsadoHoje.dias_restantes === 1 ? "dia" : "dias"}
                </Text>
                {(emp.juros_pago || 0) > 0 && jurosUsadoHoje.dias_restantes !== jurosUsadoHoje.dias && (
                  <Text style={{ color: colors.textTertiary, fontSize: 10, marginTop: 2 }}>
                    de {jurosUsadoHoje.dias} dias totais
                  </Text>
                )}
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={styles.heroLabel}>Juros a receber</Text>
                <Text style={{ color: colors.warning, fontFamily: "monospace", fontSize: 22, fontWeight: "800", marginTop: 2 }}>
                  {formatBRL(jurosUsadoHoje.juros_restante)}
                </Text>
                {(emp.juros_pago || 0) > 0 && (
                  <Text style={{ color: colors.textTertiary, fontSize: 10, marginTop: 2 }}>
                    Já pago: {formatBRL(emp.juros_pago || 0)}
                  </Text>
                )}
              </View>
            </View>
            <Text style={[styles.heroLabel, { marginTop: 8 }]}>
              {emp.periodo_taxa === "mensal"
                ? `Taxa ${emp.taxa.toFixed(2).replace(".", ",")}% ao mês ÷ 30 = juros diário proporcional`
                : `Taxa ${emp.taxa.toFixed(2).replace(".", ",")}% ao dia × ${jurosUsadoHoje.dias} dia(s)`}
            </Text>
          </View>
        )}

        {/* Ações principais (dentro do ScrollView, NÃO fixas no rodapé) */}
        <View style={styles.actionsBlock}>
          {isOpen && (
            <>
              <TouchableOpacity
                style={styles.recJurosBtn}
                onPress={onReceberJuros}
                disabled={acting}
                testID="emp-receber-juros"
              >
                <Ionicons name="trending-up" size={16} color={colors.warning} />
                <Text style={styles.recJurosText}>Receber só os juros (rolagem)</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.recJurosBtn, { backgroundColor: "rgba(59,130,246,0.10)", borderColor: "rgba(59,130,246,0.35)" }]}
                onPress={onAmortizar}
                disabled={acting}
                testID="emp-amortizar"
              >
                <Ionicons name="arrow-down-circle" size={16} color="#60a5fa" />
                <Text style={[styles.recJurosText, { color: "#60a5fa" }]}>Amortizar capital</Text>
              </TouchableOpacity>
            </>
          )}
          <TouchableOpacity
            style={[
              styles.toggleBtn,
              { backgroundColor: isOpen ? colors.primary : colors.surfaceElevated },
              acting && { opacity: 0.6 },
            ]}
            disabled={acting}
            onPress={toggleStatus}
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

        <TouchableOpacity style={styles.deleteBtn} onPress={onDelete} testID="emp-delete">
          <Ionicons name="trash-outline" size={16} color={colors.danger} />
          <Text style={styles.deleteText}>Excluir empréstimo</Text>
        </TouchableOpacity>
      </ScrollView>

      <Modal visible={showEdit} animationType="slide" transparent onRequestClose={() => setShowEdit(false)}>
        <KeyboardAvoidingView style={{ flex: 1, justifyContent: "flex-end" }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <TouchableOpacity style={{ ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.6)" }} onPress={() => setShowEdit(false)} />
          <View style={styles.editSheet}>
            <View style={styles.drag} />
            <Text style={styles.editTitle}>Editar Empréstimo</Text>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={styles.editLabel}>Valor (principal)</Text>
              <View style={{ position: "relative", justifyContent: "center" }}>
                <Text style={styles.prefix}>R$</Text>
                <TextInput style={[styles.editInput, { paddingLeft: 36 }]} value={eValor} onChangeText={(t) => setEValor(formatCurrencyInput(t))} keyboardType="numeric" placeholder="0,00" placeholderTextColor={colors.textTertiary} testID="edit-valor" />
              </View>
              <View style={{ flexDirection: "row", gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.editLabel}>Taxa (%)</Text>
                  <TextInput style={styles.editInput} value={eTaxa} onChangeText={setETaxa} keyboardType="decimal-pad" placeholder="5,00" placeholderTextColor={colors.textTertiary} testID="edit-taxa" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.editLabel}>Prazo (dias)</Text>
                  <TextInput style={styles.editInput} value={ePrazo} onChangeText={(t) => setEPrazo(t.replace(/\D/g, ""))} keyboardType="numeric" placeholder="30" placeholderTextColor={colors.textTertiary} testID="edit-prazo" />
                </View>
              </View>
              <View style={{ flexDirection: "row", gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.editLabel}>Data empréstimo</Text>
                  <TextInput style={styles.editInput} value={eDataEmp} onChangeText={(t) => setEDataEmp(formatDateInput(t))} keyboardType="numeric" placeholder="DD/MM/AAAA" placeholderTextColor={colors.textTertiary} testID="edit-data-emp" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.editLabel}>Data vencimento</Text>
                  <TextInput style={styles.editInput} value={eDataVenc} onChangeText={(t) => setEDataVenc(formatDateInput(t))} keyboardType="numeric" placeholder="DD/MM/AAAA" placeholderTextColor={colors.textTertiary} testID="edit-data-venc" />
                </View>
              </View>
              <Text style={styles.editHint}>Se você editar a data de vencimento manualmente, ela vai sobrepor o cálculo automático (prazo).</Text>
              <TouchableOpacity style={[styles.saveEditBtn, eSaving && { opacity: 0.6 }]} onPress={saveEdit} disabled={eSaving} testID="edit-salvar">
                {eSaving ? <ActivityIndicator color="#0a0a0a" /> : <Text style={styles.saveEditBtnText}>Salvar alterações</Text>}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal de receber juros com valor parcial/total */}
      <Modal visible={showRecJuros} animationType="slide" transparent onRequestClose={() => setShowRecJuros(false)}>
        <KeyboardAvoidingView style={{ flex: 1, justifyContent: "flex-end" }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <TouchableOpacity style={{ ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.6)" }} onPress={() => setShowRecJuros(false)} />
          <View style={styles.editSheet}>
            <View style={styles.editDrag} />
            <Text style={styles.editTitle}>Receber juros</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: space.md }}>
              Cliente usou o dinheiro por {jurosUsadoHoje.dias} dia(s). Juros devido: <Text style={{ color: colors.primary, fontWeight: "700" }}>{formatBRL(Math.max(0, jurosUsadoHoje.juros - (emp?.juros_pago || 0)))}</Text>
              {(emp?.juros_pago || 0) > 0 ? (
                <Text style={{ color: colors.textTertiary, fontSize: 11 }}>
                  {"\n"}(Bruto: {formatBRL(jurosUsadoHoje.juros)} − já pago: {formatBRL(emp?.juros_pago || 0)})
                </Text>
              ) : null}
            </Text>

            <Text style={styles.editLabel}>Valor a receber</Text>
            <View style={{ position: "relative", justifyContent: "center" }}>
              <Text style={{ position: "absolute", left: 12, color: colors.textTertiary, fontSize: 14, fontWeight: "600", zIndex: 1 }}>R$</Text>
              <TextInput
                style={[styles.editInput, { paddingLeft: 36, fontFamily: "monospace" }]}
                value={recValor}
                onChangeText={(t) => setRecValor(formatCurrencyInput(t))}
                keyboardType="numeric"
                placeholder="0,00"
                placeholderTextColor={colors.textTertiary}
                testID="rec-juros-valor"
              />
            </View>
            <Text style={{ color: colors.textTertiary, fontSize: 11, marginTop: 6, marginBottom: space.md }}>
              • Igual ou maior que o devido → rola o empréstimo por mais {emp?.prazo_dias ?? 30} dias{"\n"}
              • Menor que o devido → recebe parcial e deixa o restante em aberto
            </Text>

            <View style={{ flexDirection: "row", gap: 8, marginBottom: space.md }}>
              <TouchableOpacity
                style={[styles.suggestBtn]}
                onPress={() => {
                  if (!emp) return;
                  const restante = Math.max(0, jurosUsadoHoje.juros - (emp.juros_pago || 0));
                  setRecValor(restante.toFixed(2).replace(".", ","));
                }}
              >
                <Text style={styles.suggestText}>Total devido</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.suggestBtn}
                onPress={() => {
                  // Juros equivalente a 30 dias = juros do período padrão (prazo)
                  // Para taxa mensal, são exatamente 30 dias do principal × taxa
                  if (!emp) return;
                  const j30 = (emp.valor_principal || 0) * ((emp.taxa || 0) / 100);
                  setRecValor(j30.toFixed(2).replace(".", ","));
                }}
              >
                <Text style={styles.suggestText}>30 dias</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.suggestBtn}
                onPress={() => setRecValor((jurosUsadoHoje.juros / 2).toFixed(2).replace(".", ","))}
              >
                <Text style={styles.suggestText}>50%</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[styles.saveEditBtn, recSaving && { opacity: 0.6 }]}
              onPress={confirmarReceberJuros}
              disabled={recSaving}
              testID="rec-juros-confirmar"
            >
              {recSaving ? <ActivityIndicator color="#0a0a0a" /> : <Text style={styles.saveEditBtnText}>Confirmar recebimento</Text>}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal de amortização do capital */}
      <Modal visible={showAmort} animationType="slide" transparent onRequestClose={() => setShowAmort(false)}>
        <KeyboardAvoidingView style={{ flex: 1, justifyContent: "flex-end" }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <TouchableOpacity style={{ ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.6)" }} onPress={() => setShowAmort(false)} />
          <View style={styles.editSheet}>
            <View style={styles.editDrag} />
            <Text style={styles.editTitle}>Amortizar capital</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: space.md }}>
              O cliente paga parte do capital. O juros será recalculado sobre o saldo restante.
            </Text>

            <View style={{ flexDirection: "row", gap: 8, marginBottom: space.md }}>
              <View style={[styles.summaryMini, { flex: 1 }]}>
                <Text style={styles.summaryMiniLabel}>Principal atual</Text>
                <Text style={styles.summaryMiniValue}>{formatBRL(emp?.valor_principal ?? 0)}</Text>
              </View>
              <View style={[styles.summaryMini, { flex: 1 }]}>
                <Text style={styles.summaryMiniLabel}>Taxa</Text>
                <Text style={styles.summaryMiniValue}>{emp?.taxa ?? 0}%/{emp?.prazo_dias ?? 30}d</Text>
              </View>
            </View>

            <Text style={styles.editLabel}>Valor a amortizar</Text>
            <View style={{ position: "relative", justifyContent: "center" }}>
              <Text style={{ position: "absolute", left: 12, color: colors.textTertiary, fontSize: 14, fontWeight: "600", zIndex: 1 }}>R$</Text>
              <TextInput
                style={[styles.editInput, { paddingLeft: 36, fontFamily: "monospace" }]}
                value={amortValor}
                onChangeText={(t) => setAmortValor(formatCurrencyInput(t))}
                keyboardType="numeric"
                placeholder="0,00"
                placeholderTextColor={colors.textTertiary}
                testID="amort-valor"
              />
            </View>
            <Text style={{ color: colors.textTertiary, fontSize: 11, marginTop: 6, marginBottom: space.md }}>
              💡 Se o valor zerar o principal, o empréstimo será automaticamente quitado.
            </Text>

            <View style={{ flexDirection: "row", gap: 8, marginBottom: space.md }}>
              <TouchableOpacity
                style={styles.suggestBtn}
                onPress={() => setAmortValor(((emp?.valor_principal ?? 0) / 2).toFixed(2).replace(".", ","))}
              >
                <Text style={styles.suggestText}>50%</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.suggestBtn}
                onPress={() => setAmortValor((emp?.valor_principal ?? 0).toFixed(2).replace(".", ","))}
              >
                <Text style={styles.suggestText}>Total (quita)</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[styles.saveEditBtn, amortSaving && { opacity: 0.6 }]}
              onPress={confirmarAmortizar}
              disabled={amortSaving}
              testID="amort-confirmar"
            >
              {amortSaving ? <ActivityIndicator color="#0a0a0a" /> : <Text style={styles.saveEditBtnText}>Confirmar amortização</Text>}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
  editSheet: { backgroundColor: colors.surface, borderTopColor: colors.border, borderTopWidth: 1, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: space.xl, paddingBottom: space.xxl, maxHeight: "85%" },
  drag: { width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, alignSelf: "center", marginBottom: space.lg },
  editTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: "700", marginBottom: space.lg },
  editLabel: { color: colors.textSecondary, fontSize: 12, marginTop: 10, marginBottom: 6 },
  editInput: { backgroundColor: colors.inputBg, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 12, color: colors.textPrimary, fontSize: 15, fontFamily: "monospace" },
  prefix: { position: "absolute", left: 12, color: colors.textTertiary, fontSize: 14, fontWeight: "600", zIndex: 1 },
  editHint: { color: colors.textTertiary, fontSize: 11, marginTop: 10, fontStyle: "italic" },
  saveEditBtn: { marginTop: space.lg, backgroundColor: colors.primary, paddingVertical: 14, borderRadius: radius.md, alignItems: "center" },
  saveEditBtnText: { color: "#0a0a0a", fontWeight: "700", fontSize: 15 },
  suggestBtn: { flex: 1, paddingVertical: 10, alignItems: "center", borderRadius: radius.md, borderWidth: 1, borderColor: "rgba(16,185,129,0.35)", backgroundColor: "rgba(16,185,129,0.08)" },
  suggestText: { color: colors.primary, fontWeight: "700", fontSize: 12 },
  summaryMini: { padding: 10, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.inputBg },
  summaryMiniLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 0.8, textTransform: "uppercase" },
  summaryMiniValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 14, fontWeight: "700", marginTop: 4 },
  // Bloco de ações DENTRO do ScrollView (rolável junto com o conteúdo)
  actionsBlock: { gap: 10, marginTop: space.md, marginBottom: space.md },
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
