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
  Platform,
  TextInput,
  Linking,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

// Sheets com campo de texto: sobem junto com o teclado (não ficam por baixo).
const kbBehavior = Platform.OS === "ios" ? "padding" : "height";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

import { api, Emprestimo, Client } from "@/src/lib/api";
import {
  brDateToISO,
  formatBRL,
  formatCurrencyInput,
  formatDateInput,
  isoToBrDate,
  parseBRL,
} from "@/src/lib/format";
import { shiftVencimento } from "@/src/lib/localdb";
import { colors, radius, space } from "@/src/lib/theme";
import { RECEIPT_LOGO } from "@/src/lib/receiptLogo";

export default function EmprestimoDetalhe() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [emp, setEmp] = useState<Emprestimo | null>(null);
  const [cliente, setCliente] = useState<Client | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [showProrrog, setShowProrrog] = useState(false);
  const [prorrogDias, setProrrogDias] = useState<15 | 30>(30);
  const [prorrogPagarAgora, setProrrogPagarAgora] = useState(true);
  const [prorrogSaving, setProrrogSaving] = useState(false);
  const [showAmort, setShowAmort] = useState(false);
  const [amortValor, setAmortValor] = useState("");
  const [amortSaving, setAmortSaving] = useState(false);

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const e = await api.getEmprestimo(id);
        setEmp(e);
        if (e.client_id) {
          const list = await api.listClients();
          setCliente(list.find((c) => c.id === e.client_id) || null);
        }
      } catch (err: any) {
        Alert.alert("Erro", err?.message ?? "Falha");
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  const buildRecibo = (e: Emprestimo) =>
    [
      "*GR*",
      "Recibo de Empréstimo",
      "",
      `Cliente: ${e.client_name || "—"}`,
      `Data do empréstimo: ${isoToBrDate(e.data_emprestimo)}`,
      `Vencimento: ${isoToBrDate(e.data_vencimento)} (${e.prazo_dias} dias)`,
      `Tipo: ${e.tipo_juros} · ${e.taxa.toFixed(2).replace(".", ",")}% ${e.periodo_taxa === "mensal" ? "a.m." : "a.d."}`,
      "",
      `Valor sem juros: ${formatBRL(e.valor_principal)}`,
      `Juros: ${formatBRL(e.juros_total)}`,
      `Valor com juros (a receber): ${formatBRL(e.valor_total)}`,
      e.despesa ? `Despesa: ${formatBRL(e.despesa)}` : "",
      e.juros_pago ? `Juros já recebidos: ${formatBRL(e.juros_pago)}` : "",
      "",
      `Status: ${e.status.toUpperCase()}`,
      e.data_quitacao ? `Quitado em: ${isoToBrDate(e.data_quitacao)}` : "",
      e.observacoes ? `Obs: ${e.observacoes}` : "",
      "",
      "Obrigado pela preferência.",
    ]
      .filter(Boolean)
      .join("\n");

  // Mensagem de COBRANÇA via WhatsApp:
  // — Vencimento + Juros na data de hoje (inclui atraso) + Valor A Pagar (capital + juros)
  // — Termina com versículo
  // Mensagem de ATRASO: um item por mês vencido (a cada mês além de 30 dias, acrescenta outra data)
  const buildAtrasoWhatsApp = (e: Emprestimo): string | null => {
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const toDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`);
    const diasDesde = (iso: string) => Math.round((hoje.getTime() - toDate(iso).getTime()) / 86400000);
    if (!e.data_vencimento || diasDesde(e.data_vencimento) <= 0) return null;
    const P = e.valor_principal || 0;
    const tx = (e.taxa || 0) / 100;
    const jurosMes = Math.round(P * tx * (e.periodo_taxa === "mensal" ? 1 : 30) * 100) / 100;
    const datas: string[] = [];
    let d = e.data_vencimento.slice(0, 10);
    while (diasDesde(d) > 0 && datas.length < 24) {
      datas.push(d);
      d = shiftVencimento(d, 30);
    }
    const total = Math.round(jurosMes * datas.length * 100) / 100;
    const L: string[] = [];
    L.push(`⚠️ *Atenção ${e.client_name || ""}*`);
    L.push("━━━━━━━━━━━━━━━━");
    L.push("🚨 *JUROS EM ATRASO*");
    L.push(`💵 *Juros do mês:* ${formatBRL(jurosMes)}`);
    L.push(`📅 *Vencimento:* ${isoToBrDate(e.data_vencimento)}`);
    L.push(`⏰ *Dias em Atraso:* ${diasDesde(e.data_vencimento)}`);
    L.push("📊 *JUROS EM ABERTO:*");
    for (const dt of datas) L.push(`❌ ${isoToBrDate(dt)} - Em Atraso (${diasDesde(dt)}d)`);
    L.push(`💵 *Total:* ${formatBRL(total)}`);
    L.push("━━━━━━━━━━━━━━━━");
    L.push("💰 Pagamento: *CHAVE PIX CNPJ:* *42.226.796/0001-45*");
    L.push("A J F RAMOS LTDA-EQUIPECELL");
    return L.join("\n");
  };

  const buildCobrancaWhatsApp = (e: Emprestimo, jurosHoje: number): string => {
    const atraso = buildAtrasoWhatsApp(e);
    if (atraso) return atraso;
    const valorPagar = Math.round(((e.valor_principal || 0) + jurosHoje) * 100) / 100;
    const lines: string[] = [];
    lines.push(`Olá ${e.client_name || ""}, segue lembrete do seu empréstimo:`);
    lines.push("");
    lines.push(`Vencimento: ${isoToBrDate(e.data_vencimento)}`);
    lines.push(`JUROS ${formatBRL(jurosHoje)}`);
    lines.push(`Valor A PAGAR: ${formatBRL(valorPagar)}`);
    lines.push("");
    lines.push("—");
    lines.push(
      '_"Consagre ao Senhor tudo o que você faz, e os seus planos serão bem-sucedidos."_',
    );
    return lines.join("\n").trim();
  };


  const buildReciboHTML = (e: Emprestimo): string => {
    const taxaStr = `${e.taxa.toFixed(2).replace(".", ",")}% ${e.periodo_taxa === "mensal" ? "ao mês" : "ao dia"}`;
    const statusColor = e.status === "quitado" ? "#FF6B35" : "#F59E0B";
    return `
<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>Recibo GR</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; color: #0f172a; padding: 36px; }
  .brand { text-align: center; margin-bottom: 4px; }
  .brand .logo { width: 110px; height: 110px; border-radius: 14px; display: block; margin: 0 auto; }
  .brand h1 { color: #FF6B35; margin: 0; font-size: 28px; letter-spacing: -0.5px; }
  .brand p { color: #475569; margin: 6px 0 24px; font-size: 14px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 24px; margin: 0 0 18px; border-top: 1px solid #e2e8f0; border-bottom: 1px solid #e2e8f0; padding: 14px 0; }
  .grid div { font-size: 14px; }
  .grid b { color: #0f172a; }
  .grid .v { color: #475569; }
  .total { background: #FFFBEB; border: 1px solid ${statusColor}; border-radius: 10px; padding: 14px 18px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
  .total .lbl { color: #78350f; font-weight: 600; }
  .total .val { color: ${statusColor}; font-size: 22px; font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: 0.5px; background: ${statusColor}22; color: ${statusColor}; }
  .breakdown { background: #F8FAFC; border-radius: 10px; padding: 14px 18px; margin: 8px 0 22px; font-size: 13px; }
  .breakdown div { display: flex; justify-content: space-between; padding: 4px 0; }
  .breakdown b { color: #0f172a; }
  .breakdown span { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #334155; }
  .thanks { margin-top: 28px; color: #475569; text-align: center; font-style: italic; }
</style>
</head>
<body>
  <div class="brand">
    <img class="logo" src="${RECEIPT_LOGO}" alt="GR" />
    <p>Recibo de Empréstimo · <span class="badge">${e.status.toUpperCase()}</span></p>
  </div>

  <div class="grid">
    <div><b>Cliente</b><br/><span class="v">${e.client_name || "—"}</span></div>
    <div><b>Data do empréstimo</b><br/><span class="v">${isoToBrDate(e.data_emprestimo)}</span></div>
    <div><b>Vencimento</b><br/><span class="v">${isoToBrDate(e.data_vencimento)} (${e.prazo_dias} dias)</span></div>
    <div><b>Taxa</b><br/><span class="v">${taxaStr}</span></div>
    <div><b>Tipo de juros</b><br/><span class="v">${e.tipo_juros === "simples" ? "Simples" : "Composto"}</span></div>
    ${e.data_quitacao ? `<div><b>Quitado em</b><br/><span class="v">${isoToBrDate(e.data_quitacao)}</span></div>` : ""}
  </div>

  <div class="total">
    <span class="lbl">Valor total a receber</span>
    <span class="val">${formatBRL(e.valor_total)}</span>
  </div>

  <div class="breakdown">
    <div><b>Valor principal</b><span>${formatBRL(e.valor_principal)}</span></div>
    <div><b>Juros</b><span>${formatBRL(e.juros_total)}</span></div>
    ${e.despesa ? `<div><b>Despesa</b><span>${formatBRL(e.despesa)}</span></div>` : ""}
    ${e.juros_pago ? `<div><b>Juros já recebidos</b><span>${formatBRL(e.juros_pago)}</span></div>` : ""}
  </div>

  ${e.observacoes ? `<p style="font-size:13px;color:#475569;"><b>Observações:</b> ${e.observacoes}</p>` : ""}

  <p class="thanks">Obrigado pela preferência.</p>
</body>
</html>`;
  };

  const onShare = async () => {
    if (!emp) return;
    try {
      await Share.share({ message: buildRecibo(emp) });
    } catch (e) {
      console.warn(e);
    }
  };

  const onShareWhatsApp = async () => {
    if (!emp) return;
    const text = buildCobrancaWhatsApp(emp, totalComJuros.juros_hoje);
    const tel = (cliente?.telefone || "").replace(/\D/g, "");
    const full = tel ? (tel.length <= 11 ? `55${tel}` : tel) : "";
    const msg = encodeURIComponent(text);
    const url = full ? `https://wa.me/${full}?text=${msg}` : `https://wa.me/?text=${msg}`;
    try {
      const ok = await Linking.canOpenURL(url);
      if (!ok) throw new Error("WhatsApp não instalado");
      await Linking.openURL(url);
    } catch (e: any) {
      try {
        await Share.share({ message: text });
      } catch {
        Alert.alert("Erro", e?.message ?? "Não foi possível abrir o WhatsApp.");
      }
    }
  };

  const onGeneratePDF = async () => {
    if (!emp) return;
    try {
      const { uri } = await Print.printToFileAsync({ html: buildReciboHTML(emp) });
      if (Platform.OS === "web") return;
      const can = await Sharing.isAvailableAsync();
      if (can) {
        await Sharing.shareAsync(uri, {
          mimeType: "application/pdf",
          dialogTitle: "Compartilhar Recibo",
          UTI: "com.adobe.pdf",
        });
      } else {
        Alert.alert("PDF salvo", uri);
      }
    } catch (e: any) {
      Alert.alert("Erro ao gerar PDF", e?.message ?? "Falha");
    }
  };

  const toggleStatus = async () => {
    if (!emp) return;
    if (emp.status === "aberto") {
      // Novo modelo: total = principal + juros original + juros_pendente + mora (atual)
      // − juros_pago (já entrou no caixa via rolagem)
      const principal = emp.valor_principal || 0;
      const jurosOriginal = emp.juros_total || 0;
      const jurosPendente = emp.juros_pendente || 0;
      const jurosPago = emp.juros_pago || 0;
      // mora: dias entre data_vencimento atual e hoje
      const venc = new Date(`${emp.data_vencimento}T00:00:00`);
      const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
      const diasAtraso = Math.max(0, Math.round((hoje.getTime() - venc.getTime()) / 86400000));
      const i = (emp.taxa || 0) / 100;
      const mora = diasAtraso > 0
        ? (emp.periodo_taxa === "mensal" ? principal * i * (diasAtraso / 30) : principal * i * diasAtraso)
        : 0;
      const totalDevido = principal + jurosOriginal + jurosPendente + mora;
      const saldoAPagar = Math.max(0, totalDevido - jurosPago);

      const linhas: string[] = [
        `Capital: ${formatBRL(principal)}`,
        `Juros original: ${formatBRL(jurosOriginal)}`,
      ];
      if (jurosPendente > 0) linhas.push(`Juros pendente (rolagens): ${formatBRL(jurosPendente)}`);
      if (mora > 0) linhas.push(`Mora (${diasAtraso}d atrasado): ${formatBRL(mora)}`);
      if (jurosPago > 0) linhas.push(`Juros já recebido: −${formatBRL(jurosPago)}`);

      Alert.alert(
        "Quitar empréstimo?",
        `${linhas.join("\n")}\n──────────────\nTotal a receber agora: ${formatBRL(saldoAPagar)}\n\nConfirmar quitação?`,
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

  const abrirProrrog = () => {
    if (!emp) return;
    setProrrogDias(30);
    setProrrogPagarAgora(true);
    setShowProrrog(true);
  };

  const confirmarProrrog = async () => {
    if (!emp) return;
    setProrrogSaving(true);
    try {
      const next = await api.prorrogarEmprestimo(emp.id, prorrogDias, prorrogPagarAgora);
      setEmp(next);
      setShowProrrog(false);
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally {
      setProrrogSaving(false);
    }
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
    // Valor a receber = principal + juros contratados não pagos + juros de
    // renovação pendentes + mora. Renovações pagas não abatem o contratado.
    const jurosPendente = emp.juros_pendente || 0;
    const rolagemPaga = (emp.juros_pagamentos || []).reduce(
      (a: number, p: any) => a + (p?.tipo === "rolagem" && p.pagar_agora ? Number(p.valor || 0) : 0),
      0,
    );
    const jurosPago = Math.max(0, (emp.juros_pago || 0) - rolagemPaga);
    const juros_hoje_raw = Math.max(0, emp.juros_total - jurosPago) + jurosPendente + juros_atraso;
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

        {/* Botões de compartilhar (WhatsApp + PDF) */}
        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={[styles.actionBtn, styles.whatsBtn]}
            onPress={onShareWhatsApp}
            testID="btn-whatsapp-emp"
          >
            <Ionicons name="logo-whatsapp" size={18} color="#0a0a0a" />
            <Text style={styles.whatsText}>WhatsApp</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, styles.pdfBtn]}
            onPress={onGeneratePDF}
            testID="btn-pdf-emp"
          >
            <Ionicons name="document-text-outline" size={18} color={colors.textPrimary} />
            <Text style={styles.pdfText}>Gerar PDF</Text>
          </TouchableOpacity>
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
            <Row label="Juros recebido (caixa)" value={`${formatBRL(emp.juros_pago)}${emp.data_juros_recebido ? ` em ${isoToBrDate(emp.data_juros_recebido)}` : ""}`} />
          )}
          {!!emp.juros_pendente && emp.juros_pendente > 0 && (
            <>
              <Row label="Juros pendente (a receber)" value={formatBRL(emp.juros_pendente)} />
              <TouchableOpacity
                style={{
                  marginTop: 8,
                  paddingVertical: 10,
                  borderRadius: 8,
                  backgroundColor: "rgba(239,68,68,0.12)",
                  borderColor: colors.danger,
                  borderWidth: 1,
                  alignItems: "center",
                }}
                onPress={() => {
                  Alert.alert(
                    "Zerar juros pendente?",
                    `Vai zerar R$ ${(emp.juros_pendente ?? 0).toFixed(2).replace(".", ",")} de juros pendente. Use isso se o valor estiver acumulado errado por causa de uma rolagem antiga.`,
                    [
                      { text: "Cancelar", style: "cancel" },
                      {
                        text: "Zerar",
                        style: "destructive",
                        onPress: async () => {
                          try {
                            const updated = await api.zerarJurosPendenteEmprestimo(emp.id);
                            setEmp(updated as any);
                            Alert.alert("✅ Zerado!", "Juros pendente foi zerado com sucesso.");
                          } catch (e: any) {
                            Alert.alert("Erro", e?.message ?? "Falha ao zerar juros pendente");
                          }
                        },
                      },
                    ],
                  );
                }}
                testID="btn-zerar-pendente"
              >
                <Text style={{ color: colors.danger, fontWeight: "700", fontSize: 13 }}>
                  ⚠️ Zerar juros pendente (corrigir saldo)
                </Text>
              </TouchableOpacity>
            </>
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

        {Array.isArray((emp as any).amortizacoes) && (emp as any).amortizacoes.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.section}>HISTÓRICO DE AMORTIZAÇÕES</Text>
            {(emp as any).amortizacoes.map((am: any, i: number) => (
              <View key={i} style={styles.pgRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pgValor}>{formatBRL(am.valor)}</Text>
                  <Text style={styles.pgData}>Amortizado em {isoToBrDate(am.data)}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    Alert.alert(
                      "Apagar esta amortização?",
                      "Vai estornar a amortização e devolver o valor ao saldo do empréstimo.",
                      [
                        { text: "Cancelar", style: "cancel" },
                        {
                          text: "Apagar",
                          style: "destructive",
                          onPress: async () => {
                            try {
                              const updated = await api.deleteAmortizacaoEmprestimo(emp.id, i);
                              setEmp(updated as any);
                            } catch (e: any) {
                              Alert.alert("Erro", e?.message ?? "Falha ao apagar amortização");
                            }
                          },
                        },
                      ],
                    );
                  }}
                  testID={`del-amort-${i}`}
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

        {/* Ações principais (dentro do ScrollView, NÃO fixas no rodapé) */}
        <View style={styles.actionsBlock}>
          {isOpen && (
            <>
              <TouchableOpacity
                style={styles.recJurosBtn}
                onPress={abrirProrrog}
                disabled={acting}
                testID="emp-prorrogar"
              >
                <Ionicons name="calendar" size={16} color={colors.warning} />
                <Text style={styles.recJurosText}>Receber juros e prorrogar</Text>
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

      <Modal visible={showEdit} animationType="slide" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={() => setShowEdit(false)}>
        <KeyboardAvoidingView behavior={kbBehavior} keyboardVerticalOffset={16} style={{ flex: 1, justifyContent: "flex-end" }}>
          <TouchableOpacity style={{ ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.6)" }} onPress={() => setShowEdit(false)} />
          <ScrollView
            style={{ flexGrow: 0, maxHeight: "90%" }}
            contentContainerStyle={styles.editSheet}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            testID="edit-emp-sheet"
          >
            <View style={styles.drag} />
            <Text style={styles.editTitle}>Editar Empréstimo</Text>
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
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal de prorrogação (rolagem +15 / +30) */}
      <Modal visible={showProrrog} animationType="slide" transparent onRequestClose={() => setShowProrrog(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end" }}>
          <TouchableOpacity style={{ ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.6)" }} onPress={() => setShowProrrog(false)} />
          <View style={styles.editSheet}>
            <View style={styles.editDrag} />
            <Text style={styles.editTitle}>Receber juros e prorrogar</Text>
            {emp && (() => {
              const principal = emp.valor_principal || 0;
              const taxaPerc = emp.taxa || 0;
              const j = emp.periodo_taxa === "mensal"
                ? principal * (taxaPerc / 100) * (prorrogDias / 30)
                : principal * (taxaPerc / 100) * prorrogDias;
              const novoVencStr = isoToBrDate(shiftVencimento(emp.data_vencimento, prorrogDias));
              return (
                <>
                  <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: space.md }}>
                    Principal <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>{formatBRL(principal)}</Text> · Taxa {taxaPerc.toFixed(2).replace(".", ",")}%/mês
                  </Text>

                  <Text style={styles.editLabel}>Prazo da prorrogação</Text>
                  <View style={{ flexDirection: "row", gap: 8, marginBottom: space.md }}>
                    {[15, 30].map((d) => (
                      <TouchableOpacity
                        key={d}
                        style={[styles.suggestBtn, prorrogDias === d && { backgroundColor: "rgba(16,185,129,0.20)", borderColor: colors.primary, borderWidth: 2 }]}
                        onPress={() => setProrrogDias(d as 15 | 30)}
                      >
                        <Text style={[styles.suggestText, prorrogDias === d && { color: colors.primary, fontSize: 14 }]}>{d === 30 ? "+1 mês" : `+${d} dias`}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <Text style={styles.editLabel}>Quando recebe os juros?</Text>
                  <View style={{ flexDirection: "row", gap: 8, marginBottom: space.md }}>
                    <TouchableOpacity
                      style={[styles.suggestBtn, prorrogPagarAgora && { backgroundColor: "rgba(16,185,129,0.20)", borderColor: colors.primary, borderWidth: 2 }]}
                      onPress={() => setProrrogPagarAgora(true)}
                    >
                      <Text style={[styles.suggestText, prorrogPagarAgora && { color: colors.primary }]}>💰 Pagar agora</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.suggestBtn, !prorrogPagarAgora && { backgroundColor: "rgba(245,158,11,0.20)", borderColor: colors.warning, borderWidth: 2 }]}
                      onPress={() => setProrrogPagarAgora(false)}
                    >
                      <Text style={[styles.suggestText, !prorrogPagarAgora && { color: colors.warning }]}>⏳ Pagar no final</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={{ padding: 12, borderRadius: radius.md, backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border, marginBottom: space.md }}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 }}>
                      <Text style={{ color: colors.textSecondary, fontSize: 13 }}>Juros ({prorrogDias === 30 ? "+1 mês" : `+${prorrogDias}d`})</Text>
                      <Text style={{ color: colors.warning, fontFamily: "monospace", fontSize: 14, fontWeight: "700" }}>{formatBRL(j)}</Text>
                    </View>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 }}>
                      <Text style={{ color: colors.textSecondary, fontSize: 13 }}>Novo vencimento</Text>
                      <Text style={{ color: colors.textPrimary, fontFamily: "monospace", fontSize: 14, fontWeight: "700" }}>{novoVencStr}</Text>
                    </View>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 }}>
                      <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{prorrogPagarAgora ? "Entrará no caixa hoje" : "Acumulado a receber"}</Text>
                      <Text style={{ color: prorrogPagarAgora ? colors.primary : colors.warning, fontFamily: "monospace", fontSize: 14, fontWeight: "700" }}>{formatBRL(j)}</Text>
                    </View>
                  </View>
                </>
              );
            })()}
            <TouchableOpacity
              style={[styles.saveEditBtn, prorrogSaving && { opacity: 0.6 }]}
              onPress={confirmarProrrog}
              disabled={prorrogSaving}
              testID="emp-prorrog-confirmar"
            >
              {prorrogSaving ? <ActivityIndicator color="#0a0a0a" /> : <Text style={styles.saveEditBtnText}>Confirmar prorrogação</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Modal de amortização do capital */}
      <Modal visible={showAmort} animationType="slide" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={() => setShowAmort(false)}>
        <KeyboardAvoidingView behavior={kbBehavior} keyboardVerticalOffset={16} style={{ flex: 1, justifyContent: "flex-end" }}>
          <TouchableOpacity style={{ ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.6)" }} onPress={() => setShowAmort(false)} />
          <ScrollView
            style={{ flexGrow: 0, maxHeight: "90%" }}
            contentContainerStyle={styles.editSheet}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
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
          </ScrollView>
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
  actionsRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: space.md,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: radius.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  whatsBtn: { backgroundColor: "#25D366" },
  whatsText: { color: "#0a0a0a", fontWeight: "700", fontSize: 14 },
  pdfBtn: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
  },
  pdfText: { color: colors.textPrimary, fontWeight: "700", fontSize: 14 },
});
