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
  Linking,
  Platform,
  Modal,
  KeyboardAvoidingView,
  TextInput,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

import { api, Client, Operacao } from "@/src/lib/api";
import { formatBRL, formatCurrencyInput, isoToBrDate, parseBRL } from "@/src/lib/format";
import { shiftVencimento } from "@/src/lib/localdb";
import { buildAtrasoMsg, estaVencido, jurosDoMes, pixStore } from "@/src/lib/cobranca";
import CobrarModal from "@/src/components/CobrarModal";
import { colors, radius, space } from "@/src/lib/theme";
import { RECEIPT_LOGO } from "@/src/lib/receiptLogo";

export default function OperacaoDetalhe() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [op, setOp] = useState<Operacao | null>(null);
  const [cliente, setCliente] = useState<Client | null>(null);
  const [loading, setLoading] = useState(true);
  const [showProrrog, setShowProrrog] = useState(false);
  const [prorrogIdx, setProrrogIdx] = useState<number | null>(null);
  const [prorrogDias, setProrrogDias] = useState<15 | 30>(30);
  const [prorrogPagarAgora, setProrrogPagarAgora] = useState(true);
  const [prorrogSaving, setProrrogSaving] = useState(false);
  const [showAmort, setShowAmort] = useState(false);
  const [amortIdx, setAmortIdx] = useState<number | null>(null);
  const [amortValor, setAmortValor] = useState("");
  const [amortSaving, setAmortSaving] = useState(false);
  const [showCobrar, setShowCobrar] = useState(false);

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const o = await api.getOperation(id);
        setOp(o);
        if (o.client_id) {
          const list = await api.listClients();
          const found = list.find((c) => c.id === o.client_id) || null;
          setCliente(found);
        }
      } catch (e: any) {
        Alert.alert("Erro", e?.message ?? "Falha");
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  // Texto formatado conforme o modelo solicitado
  const buildReceiptText = (o: Operacao): string => {
    const lines: string[] = [];
    lines.push("*GR*");
    lines.push("Resumo da Troca de Cheques");
    lines.push("");
    lines.push(`Cliente: ${o.client_name || "—"}`);
    lines.push(`Quantidade de cheques: ${o.cheques.length}`);
    lines.push(`Valor total dos cheques: ${formatBRL(o.total_bruto)}`);
    lines.push(
      `Taxa aplicada: ${o.taxa.toFixed(2).replace(".", ",")}% ${o.periodo_taxa === "mensal" ? "ao mês" : "ao dia"}`,
    );
    lines.push(`Juros/Desconto: ${formatBRL(o.total_juros)}`);
    lines.push(`Valor líquido recebido: ${formatBRL(o.total_liquido)}`);
    lines.push(`Data da operação: ${isoToBrDate(o.data_operacao)}`);
    lines.push("");
    lines.push("Obrigado pela preferência.");
    lines.push("");
    lines.push("Detalhamento dos cheques com desconto aplicado:");
    o.cheques.forEach((c, i) => {
      lines.push(
        `Cheque ${i + 1}: ${formatBRL(c.valor)} → Juros: ${formatBRL(c.juros || 0)} → Prazo: ${c.dias || 0} dias → Valor líquido: ${formatBRL(c.liquido || 0)}`,
      );
    });
    return lines.join("\n");
  };

  // Calcula a MORA (juros do dia × dias de atraso) sobre o face value do cheque,
  // usando a mesma fórmula da operação (taxa, periodo, tipo de juros).
  // Retorna 0 se o cheque ainda não venceu.
  const _moraDoCheque = (o: Operacao, c: Operacao["cheques"][number], hoje: Date): number => {
    if (!c?.vencimento) return 0;
    const venc = new Date(`${c.vencimento}T00:00:00`);
    const dias = Math.floor((hoje.getTime() - venc.getTime()) / 86400000);
    if (dias <= 0) return 0;
    const P = c.valor || 0;
    const tx = (o.taxa || 0) / 100;
    // converte para "períodos" baseado na taxa
    const t = o.periodo_taxa === "mensal" ? dias / 30 : dias;
    if (o.tipo_juros === "composto") {
      return Math.round(P * (Math.pow(1 + tx, t) - 1) * 100) / 100;
    }
    return Math.round(P * tx * t * 100) / 100;
  };

  // Mensagem simplificada de COBRANÇA via WhatsApp:
  // — Cheques VENCIDOS primeiro (com dias de atraso + juros do dia + valor + total a pagar)
  // — Depois "A VENCER" com vencimento + valor original
  // — Termina com versículo
  const buildCobrancaWhatsApp = (o: Operacao): string => {
    const lines: string[] = [];
    lines.push("*GR*");
    lines.push("");
    lines.push(`Olá ${o.client_name || ""}, segue lembrete dos seus cheques:`);
    lines.push("");

    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const pendentes = (o.cheques || []).filter((c) => !c.recebido);
    if (pendentes.length === 0) {
      lines.push("(Nenhum cheque em aberto)");
    } else {
      const vencidos: typeof pendentes = [];
      const aVencer: typeof pendentes = [];
      pendentes.forEach((c) => {
        const venc = new Date(`${c.vencimento}T00:00:00`);
        const dias = Math.floor((hoje.getTime() - venc.getTime()) / 86400000);
        if (dias > 0) vencidos.push(c);
        else aVencer.push(c);
      });

      // VENCIDOS (mostra mora)
      let idx = 0;
      vencidos.forEach((c) => {
        idx += 1;
        const venc = new Date(`${c.vencimento}T00:00:00`);
        const dias = Math.floor((hoje.getTime() - venc.getTime()) / 86400000);
        const mora = _moraDoCheque(o, c, hoje);
        const total = (c.valor || 0) + mora;
        lines.push(`*Cheque ${idx}*`);
        lines.push(`Vencimento: ${isoToBrDate(c.vencimento)}`);
        lines.push(`ATRASO ${dias} DIAS ${formatBRL(mora)}`);
        lines.push(`Valor: ${formatBRL(c.valor || 0)}  →  ${formatBRL(total)}`);
        lines.push("");
      });

      // A VENCER
      if (aVencer.length > 0) {
        if (vencidos.length > 0) {
          lines.push("*A VENCER*");
          lines.push("");
        }
        aVencer.forEach((c) => {
          idx += 1;
          lines.push(`*Cheque ${idx}*`);
          lines.push(`Vencimento: ${isoToBrDate(c.vencimento)}`);
          lines.push(`Valor: ${formatBRL(c.valor || 0)}`);
          lines.push("");
        });
      }
    }

    lines.push("—");
    lines.push(
      '_"Consagre ao Senhor tudo o que você faz, e os seus planos serão bem-sucedidos."_',
    );
    return lines.join("\n").trim();
  };


  // HTML formatado para PDF
  const buildReceiptHTML = (o: Operacao): string => {
    const linhasCheques = o.cheques
      .map(
        (c, i) =>
          `<tr>
            <td>${i + 1}</td>
            <td>${formatBRL(c.valor)}</td>
            <td>${formatBRL(c.juros || 0)}</td>
            <td>${c.dias || 0} dias</td>
            <td>${isoToBrDate(c.vencimento)}</td>
            <td><strong>${formatBRL(c.liquido || 0)}</strong></td>
          </tr>`,
      )
      .join("");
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
  .total { background: #FFF4EF; border: 1px solid #FF6B35; border-radius: 10px; padding: 14px 18px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px; }
  .total .lbl { color: #7C2D12; font-weight: 600; }
  .total .val { color: #C2410C; font-size: 22px; font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  h2 { font-size: 14px; letter-spacing: 1px; color: #334155; margin: 8px 0 8px; text-transform: uppercase; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 9px 8px; border-bottom: 1px solid #e2e8f0; }
  th { background: #F1F5F9; color: #334155; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
  td { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .thanks { margin-top: 28px; color: #475569; text-align: center; font-style: italic; }
</style>
</head>
<body>
  <div class="brand">
    <img class="logo" src="${RECEIPT_LOGO}" alt="GR" />
    <p>Resumo da Troca de Cheques</p>
  </div>

  <div class="grid">
    <div><b>Cliente</b><br/><span class="v">${o.client_name || "—"}</span></div>
    <div><b>Data da operação</b><br/><span class="v">${isoToBrDate(o.data_operacao)}</span></div>
    <div><b>Quantidade de cheques</b><br/><span class="v">${o.cheques.length}</span></div>
    <div><b>Taxa aplicada</b><br/><span class="v">${o.taxa.toFixed(2).replace(".", ",")}% ${o.periodo_taxa === "mensal" ? "ao mês" : "ao dia"}</span></div>
    <div><b>Valor total dos cheques</b><br/><span class="v">${formatBRL(o.total_bruto)}</span></div>
    <div><b>Juros / Desconto</b><br/><span class="v">${formatBRL(o.total_juros)}</span></div>
  </div>

  <div class="total">
    <span class="lbl">Valor líquido recebido</span>
    <span class="val">${formatBRL(o.total_liquido)}</span>
  </div>

  <h2>Detalhamento dos cheques</h2>
  <table>
    <thead>
      <tr><th>#</th><th>Valor</th><th>Juros</th><th>Prazo</th><th>Vencimento</th><th>Líquido</th></tr>
    </thead>
    <tbody>${linhasCheques}</tbody>
  </table>

  <p class="thanks">Obrigado pela preferência.</p>
</body>
</html>`;
  };

  const onShareGeneric = async () => {
    if (!op) return;
    try {
      await Share.share({ message: buildReceiptText(op) });
    } catch (e) {
      console.warn(e);
    }
  };

  const onShareWhatsApp = async (comCapital: boolean) => {
    if (!op) return;
    // Cheques vencidos → mesma mensagem de JUROS EM ATRASO dos empréstimos (com PIX)
    const vencidos = (op.cheques || []).filter((c) => !c.recebido && estaVencido(c.vencimento));
    const text = vencidos.length
      ? buildAtrasoMsg(
          op.client_name || "",
          vencidos.map((c, i) => ({
            titulo: c.banco ? `Cheque ${c.banco} ${c.numero || ""}`.trim() : `Cheque ${i + 1}`,
            vencimento: c.vencimento,
            jurosMes: jurosDoMes(c.valor, op.taxa, op.periodo_taxa),
            capital: c.valor,
          })),
          await pixStore.get(),
          comCapital,
        )
      : buildCobrancaWhatsApp(op);
    const tel = (cliente?.telefone || "").replace(/\D/g, "");
    const full = tel ? (tel.length <= 11 ? `55${tel}` : tel) : "";
    const msg = encodeURIComponent(text);
    const url = full ? `https://wa.me/${full}?text=${msg}` : `https://wa.me/?text=${msg}`;
    try {
      const ok = await Linking.canOpenURL(url);
      if (!ok) throw new Error("WhatsApp não instalado");
      await Linking.openURL(url);
    } catch (e: any) {
      // fallback share
      try {
        await Share.share({ message: text });
      } catch {
        Alert.alert("Erro", e?.message ?? "Não foi possível abrir o WhatsApp.");
      }
    }
  };

  const onGeneratePDF = async () => {
    if (!op) return;
    try {
      const { uri } = await Print.printToFileAsync({ html: buildReceiptHTML(op) });
      if (Platform.OS === "web") {
        // Em web, expo-print baixa direto
        return;
      }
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
    if (!recebido) {
      // Calcula valores: na data (juros original) vs antecipado (proporcional)
      const ch = op.cheques[idx];
      const baseISO = op.data_operacao;
      const inicio = new Date(`${baseISO}T00:00:00`);
      const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
      const diasReais = Math.max(1, Math.round((hoje.getTime() - inicio.getTime()) / 86400000));
      const i = op.taxa / 100;
      let jurosAntecipado: number;
      if (op.periodo_taxa === "mensal") {
        jurosAntecipado = op.tipo_juros === "simples"
          ? ch.valor * i * (diasReais / 30)
          : ch.valor * (Math.pow(1 + i, diasReais / 30) - 1);
      } else {
        jurosAntecipado = op.tipo_juros === "simples"
          ? ch.valor * i * diasReais
          : ch.valor * (Math.pow(1 + i, diasReais) - 1);
      }
      jurosAntecipado = Math.round(jurosAntecipado * 100) / 100;
      const jurosPago = ch.juros_pago || 0;
      const jurosAntecipadoRestante = Math.max(0, Math.round((jurosAntecipado - jurosPago) * 100) / 100);
      const liquidoOriginal = ch.liquido || 0;
      const economia = Math.round((ch.valor - jurosAntecipadoRestante - liquidoOriginal) * 100) / 100;

      const blocoAntecipado = jurosPago > 0
        ? `⚡ Antecipado HOJE (${diasReais}d usados):\n  Juros proporcional: ${formatBRL(jurosAntecipado)}\n  Já pago em juros: ${formatBRL(jurosPago)}\n  Juros a pagar agora: ${formatBRL(jurosAntecipadoRestante)}\n  Cliente paga total: ${formatBRL(ch.valor)}\n  Economia pro cliente: ${formatBRL(economia)}`
        : `⚡ Antecipado HOJE (${diasReais}d usados):\n  Cliente paga: ${formatBRL(ch.valor)}\n  Juros proporcional: ${formatBRL(jurosAntecipadoRestante)}\n  Economia pro cliente: ${formatBRL(economia)}`;

      Alert.alert(
        "Como receber este cheque?",
        `📅 Na data do vencimento (${ch.dias || 0}d):\n  Cliente paga: ${formatBRL(ch.valor)}\n  Juros: ${formatBRL(ch.juros || 0)}\n\n${blocoAntecipado}`,
        [
          { text: "Cancelar", style: "cancel" },
          {
            text: "Antecipado",
            onPress: async () => {
              try {
                const next = await api.quitarChequeAntecipado(op.id, idx);
                setOp(next);
              } catch (e: any) { Alert.alert("Erro", e?.message ?? "Falha"); }
            },
          },
          {
            text: "Na data",
            onPress: async () => {
              try {
                const next = await api.receberCheque(op.id, idx);
                setOp(next);
              } catch (e: any) { Alert.alert("Erro", e?.message ?? "Falha"); }
            },
          },
        ],
      );
      return;
    }
    // já recebido → devolve
    try {
      const next = await api.devolverCheque(op.id, idx);
      setOp(next);
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    }
  };

  const abrirProrrog = (idx: number) => {
    if (!op) return;
    setProrrogIdx(idx);
    setProrrogDias(30);
    setProrrogPagarAgora(true);
    setShowProrrog(true);
  };

  const confirmarProrrog = async () => {
    if (!op || prorrogIdx == null) return;
    setProrrogSaving(true);
    try {
      const next = await api.prorrogarCheque(op.id, prorrogIdx, prorrogDias, prorrogPagarAgora);
      setOp(next);
      setShowProrrog(false);
      setProrrogIdx(null);
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally {
      setProrrogSaving(false);
    }
  };

  const onAmortizarCheque = (idx: number) => {
    setAmortIdx(idx);
    setAmortValor("");
    setShowAmort(true);
  };

  const confirmarAmortizarCheque = async () => {
    if (!op || amortIdx == null) return;
    const ch = op.cheques[amortIdx];
    if (!ch) return;
    const valorNum = parseBRL(amortValor);
    if (!valorNum || valorNum <= 0) {
      Alert.alert("Atenção", "Informe um valor maior que zero.");
      return;
    }
    if (valorNum > (ch.valor || 0) + 0.01) {
      Alert.alert("Valor inválido", `Não pode ser maior que o face atual (${formatBRL(ch.valor || 0)}).`);
      return;
    }
    setAmortSaving(true);
    try {
      const next = await api.amortizarCheque(op.id, amortIdx, valorNum);
      setOp(next);
      setShowAmort(false);
      setAmortValor("");
      const sobra = (ch.valor || 0) - valorNum;
      if (sobra <= 0) {
        Alert.alert("Quitado!", "Face do cheque foi totalmente paga. Cheque marcado como recebido.");
      } else {
        Alert.alert("Amortização registrada", `Face restante: ${formatBRL(sobra)}.\nJuros recalculado sobre o novo face.`);
      }
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally {
      setAmortSaving(false);
      setAmortIdx(null);
    }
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

  const taxaStr = `${op.taxa.toFixed(2).replace(".", ",")}% ${op.periodo_taxa === "mensal" ? "ao mês" : "ao dia"}`;
  const totalCheques = op.cheques.length;
  const recebidos = op.cheques.filter((c) => c.recebido).length;
  const emAberto = totalCheques - recebidos;
  const isOpen = emAberto > 0;
  // Total a receber = soma do face dos cheques EM ABERTO + juros_pendente (rolagem "pagar no final")
  // OBS: juros_pago NÃO desconta do face — é receita separada (já entrou no caixa via rolagem "pagar agora")
  let totalAReceber = 0;
  let jurosPendenteTotal = 0;
  op.cheques.forEach((c) => {
    if (c.recebido) return;
    totalAReceber += c.valor || 0;
    jurosPendenteTotal += c.juros_pendente || 0;
  });
  totalAReceber = Math.round((totalAReceber + jurosPendenteTotal) * 100) / 100;

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn} testID="btn-back">
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>Operação</Text>
        <View style={{ flexDirection: "row" }}>
          <TouchableOpacity
            onPress={() => router.push(`/operacao/editar/${op.id}`)}
            style={styles.iconBtn}
            testID="btn-edit"
          >
            <Ionicons name="create-outline" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={onShareGeneric} style={styles.iconBtn} testID="btn-share">
            <Ionicons name="share-outline" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}>
        {/* Hero card com status (igual empréstimo) */}
        <View style={[styles.heroCard, { borderColor: isOpen ? "rgba(245,158,11,0.4)" : "rgba(16,185,129,0.4)", alignItems: "stretch" }]}>
          <View style={styles.statusRow}>
            <Text style={styles.heroEyebrow}>{isOpen ? "TOTAL A RECEBER" : "OPERAÇÃO QUITADA"}</Text>
            <View style={[styles.badge, isOpen ? { backgroundColor: "rgba(245,158,11,0.12)" } : { backgroundColor: "rgba(16,185,129,0.12)" }]}>
              <Text style={[styles.badgeText, { color: isOpen ? colors.warning : colors.primary }]}>
                {isOpen ? "ABERTO" : "QUITADO"}
              </Text>
            </View>
          </View>
          <Text style={[styles.heroValue, { color: isOpen ? colors.warning : colors.primary, fontSize: 26 }]} testID="op-total-a-receber">
            {formatBRL(isOpen ? totalAReceber : op.total_bruto)}
          </Text>
          <View style={styles.heroRow}>
            <View>
              <Text style={styles.heroLabel}>Cheques</Text>
              <Text style={styles.heroSmall}>{totalCheques}</Text>
            </View>
            <View>
              <Text style={styles.heroLabel}>Recebidos</Text>
              <Text style={[styles.heroSmall, { color: colors.primary }]}>{recebidos}</Text>
            </View>
            <View>
              <Text style={styles.heroLabel}>Em aberto</Text>
              <Text style={[styles.heroSmall, { color: isOpen ? colors.warning : colors.textPrimary }]}>{emAberto}</Text>
            </View>
            <View>
              <Text style={styles.heroLabel}>Líquido</Text>
              <Text style={styles.heroSmall}>{formatBRL(op.total_liquido)}</Text>
            </View>
          </View>
          {isOpen && jurosPendenteTotal > 0.01 && (
            <View style={{ marginTop: 10, padding: 8, borderRadius: 8, backgroundColor: "rgba(245,158,11,0.10)", borderColor: "rgba(245,158,11,0.30)", borderWidth: 1 }}>
              <Text style={{ color: colors.warning, fontSize: 11, fontWeight: "700" }}>
                ⏳ Juros pendente (rolagens a pagar no final): {formatBRL(jurosPendenteTotal)}
              </Text>
            </View>
          )}
        </View>

        {/* Dados principais */}
        <View style={styles.card}>
          <Text style={styles.section}>DADOS</Text>
          <Row label="Cliente" value={op.client_name || "—"} />
          <Row label="Data da operação" value={isoToBrDate(op.data_operacao)} mono />
          <Row label="Quantidade de cheques" value={String(op.cheques.length)} mono />
          <Row label="Valor total dos cheques" value={formatBRL(op.total_bruto)} mono />
          <Row label="Taxa aplicada" value={taxaStr} mono />
          <Row label="Tipo de juros" value={op.tipo_juros === "simples" ? "Simples" : "Composto"} />
          <Row label="Juros / Desconto" value={formatBRL(op.total_juros)} mono danger />
          <Row label="Valor líquido pago ao cliente" value={formatBRL(op.total_liquido)} mono last />
        </View>

        {/* Botões de compartilhar */}
        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={[styles.actionBtn, styles.whatsBtn]}
            onPress={() => setShowCobrar(true)}
            testID="btn-whatsapp"
          >
            <Ionicons name="logo-whatsapp" size={18} color="#0a0a0a" />
            <Text style={styles.whatsText}>WhatsApp</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, styles.pdfBtn]}
            onPress={onGeneratePDF}
            testID="btn-pdf"
          >
            <Ionicons name="document-text-outline" size={18} color={colors.textPrimary} />
            <Text style={styles.pdfText}>Gerar PDF</Text>
          </TouchableOpacity>
        </View>

        {/* Detalhamento dos cheques (cada cheque vira um card individual igual empréstimo) */}
        <Text style={[styles.section, { marginTop: 4, marginBottom: 6, paddingHorizontal: 4 }]}>
          DETALHAMENTO DOS CHEQUES ({op.cheques.length})
        </Text>
        {op.cheques.map((c, i) => {
          const venc = new Date(`${c.vencimento}T00:00:00`);
          const hojeD = new Date(); hojeD.setHours(0, 0, 0, 0);
          const isReceived = !!c.recebido;
          const isOverdue = !isReceived && hojeD.getTime() > venc.getTime();
          const diasAtraso = isOverdue ? Math.round((hojeD.getTime() - venc.getTime()) / 86400000) : 0;
          const jurosPeriodo = c.juros || 0;
          const pago = c.juros_pago || 0;
          const pendente = c.juros_pendente || 0;
          // Modelo novo: a receber = face + juros pendente acumulado
          const valorAReceberHoje = Math.max(0, (c.valor || 0) + pendente);
          // Hoje com juros (informativo): inclui mora diária se vencido
          const iTaxa = (op.taxa || 0) / 100;
          const moraInformativa = isOverdue
            ? (op.periodo_taxa === "mensal"
                ? (c.valor || 0) * iTaxa * (diasAtraso / 30)
                : (c.valor || 0) * iTaxa * diasAtraso)
            : 0;
          const valorHojeComJuros = Math.round((valorAReceberHoje + moraInformativa) * 100) / 100;

          const statusColor = isReceived ? colors.primary : (isOverdue ? colors.danger : colors.warning);
          const statusLabel = isReceived ? "RECEBIDO" : (isOverdue ? "VENCIDO" : "ABERTO");
          const statusBg = isReceived ? "rgba(16,185,129,0.12)" : (isOverdue ? "rgba(239,68,68,0.12)" : "rgba(245,158,11,0.12)");

          return (
            <View key={i} style={[styles.heroCard, { borderColor: isReceived ? "rgba(16,185,129,0.4)" : (isOverdue ? "rgba(239,68,68,0.4)" : "rgba(245,158,11,0.4)") }]} testID={`detail-cheque-${i}`}>
              {/* Header com cheque # e status */}
              <View style={styles.statusRow}>
                <Text style={[styles.heroEyebrow, { color: colors.textPrimary, fontSize: 13 }]}>
                  CHEQUE {i + 1}{c.observacao ? ` · ${c.observacao}` : ""}
                </Text>
                <View style={[styles.badge, { backgroundColor: statusBg }]}>
                  <Text style={[styles.badgeText, { color: statusColor }]}>{statusLabel}</Text>
                </View>
              </View>

              {/* Valor em destaque */}
              <Text style={[styles.heroValue, { color: statusColor, fontSize: 24 }]}>
                {formatBRL(isReceived ? (c.valor || 0) : valorAReceberHoje)}
              </Text>
              <Text style={{ color: colors.textTertiary, fontSize: 11, marginTop: 2 }}>
                {isReceived ? "Valor recebido" : "Valor a receber"}
              </Text>
              {!isReceived && isOverdue && moraInformativa > 0.01 && (
                <View style={{ marginTop: 6, flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <Ionicons name="time" size={12} color={colors.danger} />
                  <Text style={{ color: colors.danger, fontSize: 12, fontWeight: "700" }}>
                    Hoje com juros: {formatBRL(valorHojeComJuros)}
                  </Text>
                  <Text style={{ color: colors.textTertiary, fontSize: 10 }}>
                    (+{formatBRL(moraInformativa)} de mora · {diasAtraso}d)
                  </Text>
                </View>
              )}

              {/* Breakdown row */}
              <View style={styles.heroRow}>
                <View>
                  <Text style={styles.heroLabel}>Face</Text>
                  <Text style={styles.heroSmall}>{formatBRL(c.valor || 0)}</Text>
                </View>
                <View>
                  <Text style={styles.heroLabel}>Juros</Text>
                  <Text style={[styles.heroSmall, { color: colors.warning }]}>{formatBRL(jurosPeriodo)}</Text>
                </View>
                <View>
                  <Text style={styles.heroLabel}>Líquido</Text>
                  <Text style={styles.heroSmall}>{formatBRL(c.liquido || 0)}</Text>
                </View>
                <View>
                  <Text style={styles.heroLabel}>Vencimento</Text>
                  <Text style={[styles.heroSmall, { color: isOverdue ? colors.danger : colors.textPrimary, fontSize: 12 }]}>
                    {isoToBrDate(c.vencimento)}
                  </Text>
                </View>
              </View>
              {isReceived && c.data_recebimento && (
                <Text style={{ color: colors.textTertiary, fontSize: 11, marginTop: 8, textAlign: "right" }}>
                  Recebido em {isoToBrDate(c.data_recebimento)}
                </Text>
              )}

              {/* Juros pendente (acumulado via rolagem "pagar no final") */}
              {!isReceived && pendente > 0.01 && (
                <View style={{ marginTop: 10, padding: 8, borderRadius: 8, backgroundColor: "rgba(245,158,11,0.10)", borderColor: "rgba(245,158,11,0.30)", borderWidth: 1 }}>
                  <Text style={{ color: colors.warning, fontSize: 11, fontWeight: "700" }}>
                    ⏳ Juros pendente (pagar no final): {formatBRL(pendente)}
                  </Text>
                  <Text style={{ color: colors.textTertiary, fontSize: 10, marginTop: 2 }}>
                    Acumulado via prorrogações sem pagamento — entra junto com o face
                  </Text>
                </View>
              )}

              {/* Juros já pagos */}
              {pago > 0 && (
                <View style={{ marginTop: 10, padding: 8, borderRadius: 8, backgroundColor: "rgba(16,185,129,0.06)", borderColor: "rgba(16,185,129,0.2)", borderWidth: 1 }}>
                  <Text style={{ color: colors.primary, fontSize: 11, fontWeight: "700" }}>
                    ✓ Juros já recebidos: {formatBRL(pago)}
                  </Text>
                </View>
              )}

              {/* Histórico de pagamentos parciais e rolagens */}
              {Array.isArray((c as any).juros_pagamentos) && (c as any).juros_pagamentos.length > 0 && (
                <View style={{ marginTop: 12, paddingTop: 10, borderTopColor: colors.border, borderTopWidth: 1 }}>
                  <Text style={[styles.section, { marginBottom: 6 }]}>HISTÓRICO</Text>
                  {(c as any).juros_pagamentos.map((p: any, pi: number) => {
                    const isRolagem = p.tipo === "rolagem";
                    return (
                      <View key={pi} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 6, borderBottomColor: colors.border, borderBottomWidth: pi < (c as any).juros_pagamentos.length - 1 ? 1 : 0 }}>
                        <View style={{ flex: 1 }}>
                          {isRolagem ? (
                            <>
                              <Text style={{ color: p.pagar_agora ? colors.primary : colors.warning, fontFamily: "monospace", fontSize: 13, fontWeight: "700" }}>
                                {p.pagar_agora ? "💰" : "⏳"} +{p.dias}d · {formatBRL(p.valor)} {p.pagar_agora ? "(pago)" : "(no final)"}
                              </Text>
                              <Text style={{ color: colors.textTertiary, fontSize: 10, marginTop: 2 }}>
                                {isoToBrDate(p.data)} · Venc {p.vencimento_anterior ? isoToBrDate(p.vencimento_anterior) : "?"} → {p.vencimento_novo ? isoToBrDate(p.vencimento_novo) : "?"}
                              </Text>
                            </>
                          ) : (
                            <>
                              <Text style={{ color: colors.primary, fontFamily: "monospace", fontSize: 13, fontWeight: "700" }}>
                                {formatBRL(p.valor)}
                              </Text>
                              <Text style={{ color: colors.textTertiary, fontSize: 10, marginTop: 2 }}>
                                Pago em {isoToBrDate(p.data)}
                                {p.dias_usados ? ` · ${p.dias_usados}d` : ""}
                              </Text>
                            </>
                          )}
                        </View>
                        <TouchableOpacity
                          onPress={() => {
                            Alert.alert(
                              isRolagem ? "Desfazer prorrogação?" : "Apagar este recebimento?",
                              isRolagem
                                ? `Vai voltar o vencimento para ${p.vencimento_anterior ? isoToBrDate(p.vencimento_anterior) : "anterior"} e estornar ${formatBRL(p.valor)} do ${p.pagar_agora ? "caixa" : "juros pendente"}.`
                                : "Vai estornar o valor recebido.",
                              [
                                { text: "Cancelar", style: "cancel" },
                                {
                                  text: isRolagem ? "Desfazer" : "Apagar",
                                  style: "destructive",
                                  onPress: async () => {
                                    try {
                                      const next = await api.deletePagamentoCheque(op.id, i, pi);
                                      setOp(next);
                                    } catch (e: any) {
                                      Alert.alert("Erro", e?.message ?? "Falha ao apagar");
                                    }
                                  },
                                },
                              ],
                            );
                          }}
                          testID={`del-pg-cheque-${i}-${pi}`}
                        >
                          <Ionicons name="trash-outline" size={18} color={colors.danger} />
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              )}

              {/* Action buttons */}
              {!isReceived ? (
                <View style={{ marginTop: 16, gap: 8 }}>
                  <TouchableOpacity
                    style={styles.recJurosBtn}
                    onPress={() => abrirProrrog(i)}
                    testID={`prorrogar-cheque-${i}`}
                  >
                    <Ionicons name="calendar" size={16} color={colors.warning} />
                    <Text style={styles.recJurosText}>Receber juros e prorrogar</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.recJurosBtn, { backgroundColor: "rgba(59,130,246,0.10)", borderColor: "rgba(59,130,246,0.35)" }]}
                    onPress={() => onAmortizarCheque(i)}
                    testID={`amortizar-cheque-${i}`}
                  >
                    <Ionicons name="arrow-down-circle" size={16} color="#60a5fa" />
                    <Text style={[styles.recJurosText, { color: "#60a5fa" }]}>Amortizar capital</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.quitarBtn}
                    onPress={() => toggleCheque(i, false)}
                    testID={`toggle-cheque-${i}`}
                  >
                    <Ionicons name="checkmark-circle" size={18} color="#0a0a0a" />
                    <Text style={styles.quitarBtnText}>Marcar como Recebido</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  style={[styles.recJurosBtn, { marginTop: 16, backgroundColor: "rgba(148,163,184,0.10)", borderColor: "rgba(148,163,184,0.30)" }]}
                  onPress={() => toggleCheque(i, true)}
                  testID={`toggle-cheque-${i}`}
                >
                  <Ionicons name="refresh" size={16} color={colors.textSecondary} />
                  <Text style={[styles.recJurosText, { color: colors.textSecondary }]}>Marcar como aberto</Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })}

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

      {/* Modal de prorrogação (rolagem +15 / +30) */}
      <Modal visible={showProrrog} animationType="slide" transparent onRequestClose={() => setShowProrrog(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end" }}>
          <TouchableOpacity style={{ ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.6)" }} onPress={() => setShowProrrog(false)} />
          <View style={styles.recSheet}>
            <View style={styles.recDrag} />
            <Text style={styles.recTitle}>Receber juros e prorrogar</Text>
            {prorrogIdx != null && op?.cheques[prorrogIdx] && (() => {
              const ch = op.cheques[prorrogIdx]!;
              const face = ch.valor || 0;
              const i = (op.taxa || 0) / 100;
              const j = op.periodo_taxa === "mensal" ? face * i * (prorrogDias / 30) : face * i * prorrogDias;
              const novoVencStr = isoToBrDate(shiftVencimento(ch.vencimento, prorrogDias));
              return (
                <>
                  <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: space.md }}>
                    Cheque <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>#{prorrogIdx + 1}</Text> · Face <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>{formatBRL(face)}</Text> · Taxa {(op.taxa || 0).toFixed(2).replace(".", ",")}%/mês
                  </Text>

                  {/* Escolha de prazo */}
                  <Text style={styles.recLabel}>Prazo da prorrogação</Text>
                  <View style={{ flexDirection: "row", gap: 8, marginBottom: space.md }}>
                    {[15, 30].map((d) => (
                      <TouchableOpacity
                        key={d}
                        style={[styles.recSuggestBtn, prorrogDias === d && { backgroundColor: "rgba(16,185,129,0.20)", borderColor: colors.primary, borderWidth: 2 }]}
                        onPress={() => setProrrogDias(d as 15 | 30)}
                      >
                        <Text style={[styles.recSuggestText, prorrogDias === d && { color: colors.primary, fontSize: 14 }]}>{d === 30 ? "+1 mês" : `+${d} dias`}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {/* Escolha de pagamento */}
                  <Text style={styles.recLabel}>Quando recebe os juros?</Text>
                  <View style={{ flexDirection: "row", gap: 8, marginBottom: space.md }}>
                    <TouchableOpacity
                      style={[styles.recSuggestBtn, prorrogPagarAgora && { backgroundColor: "rgba(16,185,129,0.20)", borderColor: colors.primary, borderWidth: 2 }]}
                      onPress={() => setProrrogPagarAgora(true)}
                    >
                      <Text style={[styles.recSuggestText, prorrogPagarAgora && { color: colors.primary }]}>💰 Pagar agora</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.recSuggestBtn, !prorrogPagarAgora && { backgroundColor: "rgba(245,158,11,0.20)", borderColor: colors.warning, borderWidth: 2 }]}
                      onPress={() => setProrrogPagarAgora(false)}
                    >
                      <Text style={[styles.recSuggestText, !prorrogPagarAgora && { color: colors.warning }]}>⏳ Pagar no final</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Resumo */}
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
              style={[styles.recBtn, prorrogSaving && { opacity: 0.6 }]}
              onPress={confirmarProrrog}
              disabled={prorrogSaving}
              testID="prorrogar-cheque-confirmar"
            >
              {prorrogSaving ? <ActivityIndicator color="#0a0a0a" /> : <Text style={styles.recBtnText}>Confirmar prorrogação</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Modal de amortização do cheque */}
      <Modal visible={showAmort} animationType="slide" transparent onRequestClose={() => setShowAmort(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end" }}>
          <TouchableOpacity style={{ ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.6)" }} onPress={() => setShowAmort(false)} />
          <View style={styles.recSheet}>
            <View style={styles.recDrag} />
            <Text style={styles.recTitle}>Amortizar capital do cheque</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: space.md }}>
              Cliente paga parte do face do cheque. O juros recalcula sobre o saldo restante.
            </Text>
            {amortIdx != null && op?.cheques[amortIdx] && (
              <Text style={{ color: colors.textTertiary, fontSize: 11, marginBottom: space.md }}>
                Face atual: <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>{formatBRL(op.cheques[amortIdx].valor || 0)}</Text> · Taxa {op.taxa}%/30d
              </Text>
            )}

            <Text style={styles.recLabel}>Valor a amortizar</Text>
            <View style={{ position: "relative", justifyContent: "center" }}>
              <Text style={{ position: "absolute", left: 12, color: colors.textTertiary, fontSize: 14, fontWeight: "600", zIndex: 1 }}>R$</Text>
              <TextInput
                style={[styles.recInput, { paddingLeft: 36, fontFamily: "monospace" }]}
                value={amortValor}
                onChangeText={(t) => setAmortValor(formatCurrencyInput(t))}
                keyboardType="numeric"
                placeholder="0,00"
                placeholderTextColor={colors.textTertiary}
                testID="amort-cheque-valor"
              />
            </View>
            <Text style={{ color: colors.textTertiary, fontSize: 11, marginTop: 6, marginBottom: space.md }}>
              💡 Se o valor zerar o face, o cheque é marcado como recebido automaticamente.
            </Text>

            <View style={{ flexDirection: "row", gap: 8, marginBottom: space.md }}>
              <TouchableOpacity
                style={styles.recSuggestBtn}
                onPress={() => {
                  if (amortIdx == null || !op) return;
                  const ch = op.cheques[amortIdx];
                  if (!ch) return;
                  setAmortValor(((ch.valor || 0) / 2).toFixed(2).replace(".", ","));
                }}
              >
                <Text style={styles.recSuggestText}>50%</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.recSuggestBtn}
                onPress={() => {
                  if (amortIdx == null || !op) return;
                  const ch = op.cheques[amortIdx];
                  if (!ch) return;
                  setAmortValor((ch.valor || 0).toFixed(2).replace(".", ","));
                }}
              >
                <Text style={styles.recSuggestText}>Total (quita)</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[styles.recBtn, amortSaving && { opacity: 0.6 }]}
              onPress={confirmarAmortizarCheque}
              disabled={amortSaving}
              testID="amort-cheque-confirmar"
            >
              {amortSaving ? <ActivityIndicator color="#0a0a0a" /> : <Text style={styles.recBtnText}>Confirmar amortização</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <CobrarModal visible={showCobrar} onClose={() => setShowCobrar(false)} onPick={onShareWhatsApp} />
    </SafeAreaView>
  );
}

function Row({
  label,
  value,
  mono,
  danger,
  last,
}: {
  label: string;
  value: string;
  mono?: boolean;
  danger?: boolean;
  last?: boolean;
}) {
  return (
    <View style={[styles.rowKV, last && { borderBottomWidth: 0 }]}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text
        style={[
          styles.rowValue,
          mono && { fontFamily: "monospace" },
          danger && { color: colors.danger },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Modal "Receber juros"
  recSheet: { backgroundColor: colors.surface, borderTopColor: colors.border, borderTopWidth: 1, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: space.lg, paddingBottom: space.xxl },
  recDrag: { width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, alignSelf: "center", marginBottom: space.md },
  recTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: "700", marginBottom: space.sm },
  recLabel: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1, fontWeight: "700", textTransform: "uppercase", marginBottom: 6 },
  recInput: { backgroundColor: colors.inputBg, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, paddingVertical: 12, paddingHorizontal: 12, color: colors.textPrimary, fontSize: 16 },
  recBtn: { backgroundColor: colors.primary, paddingVertical: 14, borderRadius: radius.md, alignItems: "center" },
  recBtnText: { color: "#0a0a0a", fontWeight: "700", fontSize: 15 },
  recSuggestBtn: { flex: 1, paddingVertical: 10, alignItems: "center", borderRadius: radius.md, borderWidth: 1, borderColor: "rgba(16,185,129,0.35)", backgroundColor: "rgba(16,185,129,0.08)" },
  recSuggestText: { color: colors.primary, fontWeight: "700", fontSize: 12 },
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
  brandCard: {
    alignItems: "center",
    paddingVertical: space.lg,
    paddingHorizontal: space.lg,
    backgroundColor: colors.surface,
    borderColor: "rgba(16,185,129,0.3)",
    borderWidth: 1,
    borderRadius: radius.xl,
    marginBottom: space.md,
  },
  brandName: {
    color: colors.primary,
    fontSize: 28,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  brandSub: {
    color: colors.textSecondary,
    fontSize: 13,
    marginTop: 4,
    letterSpacing: 0.3,
  },
  heroCard: {
    backgroundColor: colors.surface,
    borderColor: "rgba(16,185,129,0.4)",
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: space.xl,
    marginBottom: space.md,
  },
  statusRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.sm },
  badgeText: { fontSize: 10, fontWeight: "700", letterSpacing: 0.5 },
  heroRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: space.lg,
    paddingTop: space.lg,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    flexWrap: "wrap",
    gap: 8,
  },
  heroLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
  heroSmall: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 14, fontWeight: "700", marginTop: 2 },
  heroEyebrow: {
    color: colors.textTertiary,
    fontSize: 11,
    letterSpacing: 1.5,
    fontWeight: "700",
  },
  heroValue: {
    color: colors.primary,
    fontFamily: "monospace",
    fontSize: 28,
    fontWeight: "800",
    marginTop: 6,
  },
  heroThanks: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 10,
    fontStyle: "italic",
  },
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
    alignItems: "center",
    paddingVertical: 9,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    gap: 12,
  },
  rowLabel: { color: colors.textSecondary, fontSize: 13, flexShrink: 1 },
  rowValue: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: "700",
    textAlign: "right",
  },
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 13,
    backgroundColor: "rgba(245,158,11,0.10)",
    borderColor: "rgba(245,158,11,0.35)",
    borderWidth: 1,
    borderRadius: radius.md,
  },
  recJurosText: { color: colors.warning, fontSize: 14, fontWeight: "700" },
  quitarBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  quitarBtnText: { color: "#0a0a0a", fontSize: 15, fontWeight: "700" },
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
  chequeTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: "600", flexShrink: 1 },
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
