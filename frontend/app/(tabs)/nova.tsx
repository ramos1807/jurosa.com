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
  Linking,
  Share,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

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
import { storage } from "@/src/utils/storage";
import { RECEIPT_LOGO } from "@/src/lib/receiptLogo";

type ChequeDraft = {
  observacao: string;
  valorText: string;
  vencimentoText: string;
};

const emptyCheque = (): ChequeDraft => ({ observacao: "", valorText: "", vencimentoText: "" });

export default function NovaOperacao() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tipo?: string }>();
  const [tipo, setTipo] = useState<"escolher" | "cheque">(
    params.tipo === "cheque" ? "cheque" : "escolher",
  );
  const [autoRestore, setAutoRestore] = useState(false);
  const [draftInfo, setDraftInfo] = useState<{
    cliente: string;
    qtdCheques: number;
    valorTotal: number;
    savedAt: string;
  } | null>(null);

  const DRAFT_KEY = "nova_cheque_draft_v1";

  const loadDraftInfo = useCallback(async () => {
    const raw = await storage.getItem(DRAFT_KEY, "");
    if (!raw || typeof raw !== "string") {
      setDraftInfo(null);
      return;
    }
    let d: any = null;
    try {
      d = JSON.parse(raw);
    } catch {
      await storage.removeItem(DRAFT_KEY);
      setDraftInfo(null);
      return;
    }
    if (!d || d.dia !== todayISO()) {
      await storage.removeItem(DRAFT_KEY);
      setDraftInfo(null);
      return;
    }
    const cheques = Array.isArray(d.cheques) ? d.cheques : [];
    const valorTotal = cheques.reduce((s: number, c: any) => s + (parseBRL(c?.valorText || "") || 0), 0);
    setDraftInfo({
      cliente: d.clienteNome || "(sem cliente)",
      qtdCheques: cheques.length,
      valorTotal,
      savedAt: d.savedAt || "",
    });
  }, []);

  // recarrega o rascunho ao voltar pra escolher
  useFocusEffect(
    useCallback(() => {
      if (tipo === "escolher") loadDraftInfo();
    }, [tipo, loadDraftInfo]),
  );

  const discardDraft = () => {
    Alert.alert("Descartar rascunho?", "O rascunho de hoje será apagado.", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Descartar",
        style: "destructive",
        onPress: async () => {
          await storage.removeItem(DRAFT_KEY);
          setDraftInfo(null);
        },
      },
    ]);
  };

  if (tipo === "escolher") {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={styles.chooserBox}>
          <Text style={styles.chooserTitle}>Nova operação</Text>
          <Text style={styles.chooserSubtitle}>Escolha o tipo de operação</Text>
          <TouchableOpacity
            style={styles.choiceCard}
            onPress={() => {
              setAutoRestore(false);
              setTipo("cheque");
            }}
            testID="choose-cheque"
          >
            <View style={styles.choiceIcon}>
              <Ionicons name="document-text" size={28} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.choiceTitle}>Troca de Cheque</Text>
              <Text style={styles.choiceDesc}>1+ cheques · juros descontado na entrega</Text>
            </View>
            <Ionicons name="chevron-forward" size={22} color={colors.textTertiary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.choiceCard}
            onPress={() => router.push("/emprestimos?new=1")}
            testID="choose-emprestimo"
          >
            <View style={styles.choiceIcon}>
              <Ionicons name="cash" size={28} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.choiceTitle}>Empréstimo</Text>
              <Text style={styles.choiceDesc}>Capital · prazo · juros sobre principal</Text>
            </View>
            <Ionicons name="chevron-forward" size={22} color={colors.textTertiary} />
          </TouchableOpacity>

          {/* Rascunho do dia (apaga sozinho às 00:00) */}
          {draftInfo && (
            <View style={styles.draftRow}>
              <TouchableOpacity
                style={styles.draftCard}
                onPress={() => {
                  setAutoRestore(true);
                  setTipo("cheque");
                }}
                activeOpacity={0.85}
                testID="draft-card"
              >
                <View style={styles.draftIcon}>
                  <Ionicons name="bookmark" size={22} color={colors.warning} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.draftCardTitle}>Rascunho de hoje</Text>
                  <Text style={styles.draftCardMeta}>
                    {draftInfo.cliente}
                    {draftInfo.qtdCheques > 0
                      ? ` · ${draftInfo.qtdCheques} cheque${draftInfo.qtdCheques > 1 ? "s" : ""}`
                      : ""}
                  </Text>
                  {draftInfo.valorTotal > 0 && (
                    <Text style={styles.draftCardValor}>
                      Total: {formatBRL(draftInfo.valorTotal)}
                    </Text>
                  )}
                  <Text style={styles.draftCardHint}>
                    Toque para continuar · expira às 00:00
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={22} color={colors.warning} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={discardDraft}
                style={styles.draftDeleteBtn}
                testID="draft-discard"
              >
                <Ionicons name="close-circle" size={26} color={colors.textTertiary} />
              </TouchableOpacity>
            </View>
          )}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <ChequeForm
      onBack={() => {
        setAutoRestore(false);
        setTipo("escolher");
      }}
      autoRestore={autoRestore}
    />
  );
}

function ChequeForm({ onBack, autoRestore = false }: { onBack: () => void; autoRestore?: boolean }) {
  const router = useRouter();

  const DRAFT_KEY = "nova_cheque_draft_v1";
  const todayKey = () => todayISO(); // "YYYY-MM-DD"
  const [savingDraft, setSavingDraft] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);

  const [tipoJuros, setTipoJuros] = useState<"simples" | "composto">("simples");
  const [periodoTaxa, setPeriodoTaxa] = useState<"mensal" | "diaria">("mensal");
  const [taxaText, setTaxaText] = useState("");
  const [dataOperacaoText, setDataOperacaoText] = useState(isoToBrDate(todayISO()));
  const [despesaText, setDespesaText] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [obsCliente, setObsCliente] = useState("");
  const [clienteNome, setClienteNome] = useState("");
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);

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

  // ----- RASCUNHO (válido só pelo dia) -----
  const isFormDirty = useCallback(() => {
    if (clienteId || clienteNome.trim()) return true;
    if (taxaText.trim() || despesaText.trim() || observacoes.trim()) return true;
    if (cheques.some((c) => c.valorText.trim() || c.vencimentoText.trim() || c.observacao.trim()))
      return true;
    return false;
  }, [clienteId, clienteNome, taxaText, despesaText, observacoes, cheques]);

  // Restaura rascunho do dia (silenciosamente, só se autoRestore=true vindo do card)
  useEffect(() => {
    if (!autoRestore) return;
    (async () => {
      const raw = await storage.getItem(DRAFT_KEY, "");
      if (!raw || typeof raw !== "string") return;
      let draft: any = null;
      try {
        draft = JSON.parse(raw);
      } catch {
        await storage.removeItem(DRAFT_KEY);
        return;
      }
      if (!draft || draft.dia !== todayKey()) {
        if (draft) await storage.removeItem(DRAFT_KEY);
        return;
      }
      setTipoJuros(draft.tipoJuros || "simples");
      setPeriodoTaxa(draft.periodoTaxa || "mensal");
      setTaxaText(draft.taxaText || "");
      setDataOperacaoText(draft.dataOperacaoText || isoToBrDate(todayISO()));
      setDespesaText(draft.despesaText || "");
      setObservacoes(draft.observacoes || "");
      setObsCliente(draft.obsCliente || "");
      setClienteNome(draft.clienteNome || "");
      setClienteId(draft.clienteId || null);
      setCheques(draft.cheques?.length ? draft.cheques : [emptyCheque()]);
      setHasDraft(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRestore]);

  const saveAsDraft = async () => {
    if (!isFormDirty()) {
      Alert.alert("Atenção", "Preencha pelo menos um campo antes de salvar em rascunho.");
      return;
    }
    setSavingDraft(true);
    try {
      const draft = {
        dia: todayKey(),
        savedAt: new Date().toISOString(),
        tipoJuros,
        periodoTaxa,
        taxaText,
        dataOperacaoText,
        despesaText,
        observacoes,
        obsCliente,
        clienteNome,
        clienteId,
        cheques,
      };
      await storage.setItem(DRAFT_KEY, JSON.stringify(draft));
      setHasDraft(true);
      Alert.alert(
        "Rascunho salvo",
        "Você pode continuar essa operação mais tarde. O rascunho expira no fim do dia.",
        [
          {
            text: "Continuar editando",
            style: "cancel",
          },
          {
            text: "Limpar formulário",
            onPress: () => {
              setCheques([emptyCheque()]);
              setTaxaText("");
              setDespesaText("");
              setObservacoes("");
              setObsCliente("");
              setClienteNome("");
              setClienteId(null);
              setPreview(null);
            },
          },
        ],
      );
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha ao salvar rascunho.");
    } finally {
      setSavingDraft(false);
    }
  };

  const clearDraft = async () => {
    await storage.removeItem(DRAFT_KEY);
    setHasDraft(false);
  };
  // ----- /RASCUNHO -----

  // Função robusta de normalização: remove acentos, caixa baixa, trim
  const normalize = (s: string) =>
    (s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();

  const clientesFiltrados = useMemo(() => {
    const q = normalize(clienteNome);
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
  }, [clienteNome, clientes]);

  const taxaNum = useMemo(() => {
    const v = taxaText.replace(",", ".");
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  }, [taxaText]);

  const despesaNum = useMemo(() => parseBRL(despesaText), [despesaText]);

  const dataOperacaoISO = useMemo(
    () => brDateToISO(dataOperacaoText) ?? todayISO(),
    [dataOperacaoText],
  );

  // Para salvar, exigimos todos os campos preenchidos em cada cheque incluído.
  const buildPayloadCheques = useCallback((): Cheque[] => {
    return cheques
      .map((c) => {
        const valor = parseBRL(c.valorText);
        const vencISO = brDateToISO(c.vencimentoText);
        if (!valor || !vencISO) return null;
        return {
          observacao: c.observacao,
          valor,
          vencimento: vencISO,
        } as Cheque;
      })
      .filter(Boolean) as Cheque[];
  }, [cheques]);

  // Para o preview, mandamos TODOS os cheques mantendo o índice original.
  const buildPreviewCheques = useCallback((): { cheques: Cheque[]; anyValid: boolean } => {
    const baseISO = brDateToISO(dataOperacaoText) ?? todayISO();
    let anyValid = false;
    const out = cheques.map((c) => {
      const valor = parseBRL(c.valorText);
      const vencISO = brDateToISO(c.vencimentoText);
      if (valor > 0 && vencISO) anyValid = true;
      return {
        observacao: c.observacao,
        valor: valor || 0,
        vencimento: vencISO || baseISO,
      } as Cheque;
    });
    return { cheques: out, anyValid };
  }, [cheques, dataOperacaoText]);

  useEffect(() => {
    const { cheques: previewCheques, anyValid } = buildPreviewCheques();
    if (!anyValid || taxaNum <= 0) {
      setPreview(null);
      return;
    }
    setCalculating(true);
    const t = setTimeout(async () => {
      try {
        const res = await api.calc({
          cheques: previewCheques,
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
  }, [buildPreviewCheques, taxaNum, tipoJuros, periodoTaxa, dataOperacaoISO]);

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
      // Auto-cadastra cliente se um nome foi digitado mas nenhum cliente foi
      // selecionado da lista. Assim ele aparece em Clientes depois.
      let effectiveClientId = clienteId;
      const trimmedNome = (clienteNome || "").trim();
      if (!effectiveClientId && trimmedNome) {
        try {
          const existing = await api.listClients();
          const match = existing.find(
            (c) => c.nome.trim().toLowerCase() === trimmedNome.toLowerCase(),
          );
          if (match) {
            effectiveClientId = match.id;
          } else {
            const novo = await api.createClient({ nome: trimmedNome });
            effectiveClientId = novo.id;
          }
        } catch {
          // segue sem cliente se der ruim
        }
      }
      const op = await api.createOperation({
        client_id: effectiveClientId,
        client_name: clienteNome,
        cheques: payloadCheques,
        tipo_juros: tipoJuros,
        taxa: taxaNum,
        periodo_taxa: periodoTaxa,
        data_operacao: dataOperacaoISO,
        despesa: despesaNum,
        observacoes,
      });
      setCheques([emptyCheque()]);
      setObservacoes("");
      setDespesaText("");
      setClienteNome("");
      setClienteId(null);
      setPreview(null);
      await clearDraft();
      router.push(`/operacao/${op.id}`);
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha ao salvar.");
    } finally {
      setSaving(false);
    }
  };

  const totalSemJuros = preview?.total_bruto ?? 0;
  const totalJuros = preview?.total_juros ?? 0;
  const totalLiquido = preview?.total_liquido ?? 0;

  const buildPropostaTexto = (): string => {
    if (!preview) return "";
    const lines: string[] = [];
    lines.push("*GR — Proposta de Troca de Cheques*");
    lines.push("");
    if (clienteNome) lines.push(`Cliente: ${clienteNome}`);
    lines.push(`Data da operação: ${dataOperacaoText || isoToBrDate(todayISO())}`);
    lines.push(`Quantidade de cheques: ${preview.cheques.length}`);
    lines.push(`Valor total dos cheques: ${formatBRL(preview.total_bruto)}`);
    lines.push(
      `Taxa aplicada: ${taxaNum.toFixed(2).replace(".", ",")}% ${periodoTaxa === "mensal" ? "ao mês" : "ao dia"} (${tipoJuros === "simples" ? "juros simples" : "juros compostos"})`,
    );
    lines.push(`Juros/Desconto: ${formatBRL(preview.total_juros)}`);
    if (despesaNum > 0) lines.push(`Despesa: ${formatBRL(despesaNum)}`);
    lines.push(
      `*Valor líquido a receber: ${formatBRL(Math.max(0, preview.total_liquido - despesaNum))}*`,
    );
    lines.push("");
    lines.push("Detalhamento dos cheques:");
    preview.cheques.forEach((c, i) => {
      lines.push(
        `Cheque ${i + 1}: ${formatBRL(c.valor)} → Juros: ${formatBRL(c.juros || 0)} → Prazo: ${c.dias || 0} dias → Líquido: ${formatBRL(c.liquido || 0)}`,
      );
    });
    if (obsCliente.trim()) {
      lines.push("");
      lines.push(`Observação: ${obsCliente.trim()}`);
    }
    lines.push("");
    lines.push("Você aprova esta proposta?");
    return lines.join("\n");
  };

  const buildPropostaHTML = (): string => {
    if (!preview) return "";
    const linhasCheques = preview.cheques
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
    const liquidoFinal = Math.max(0, preview.total_liquido - despesaNum);
    const obsBlock = obsCliente.trim()
      ? `<div class="obs"><b>Observação:</b> ${obsCliente
          .trim()
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")}</div>`
      : "";
    return `
<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8" /><title>Proposta GR</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; color: #0f172a; padding: 36px; }
  .brand { text-align: center; margin-bottom: 4px; }
  .brand .logo { width: 110px; height: 110px; border-radius: 14px; display: block; margin: 0 auto; }
  .brand h1 { color: #FF6B35; margin: 0; font-size: 28px; }
  .brand p { color: #475569; margin: 6px 0 24px; font-size: 14px; }
  .pill { display:inline-block; background:#FEF3C7; color:#92400E; padding:4px 10px; border-radius:999px; font-size:11px; font-weight:700; letter-spacing:0.5px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 24px; margin: 18px 0; border-top: 1px solid #e2e8f0; border-bottom: 1px solid #e2e8f0; padding: 14px 0; }
  .grid div { font-size: 14px; }
  .grid b { color: #0f172a; }
  .grid .v { color: #475569; }
  .total { background: #FFF4EF; border: 1px solid #FF6B35; border-radius: 10px; padding: 14px 18px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; }
  .total .lbl { color: #7C2D12; font-weight: 600; }
  .total .val { color: #C2410C; font-size: 22px; font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  h2 { font-size: 14px; letter-spacing: 1px; color: #334155; margin: 8px 0; text-transform: uppercase; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 9px 8px; border-bottom: 1px solid #e2e8f0; }
  th { background: #F1F5F9; color: #334155; font-size: 11px; text-transform: uppercase; }
  td { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .obs { background: #F8FAFC; border-left: 3px solid #FF6B35; padding: 10px 14px; font-size: 13px; color: #334155; margin: 16px 0; border-radius: 4px; }
  .approval { margin-top: 28px; padding: 16px; border: 2px dashed #FF6B35; border-radius: 10px; text-align: center; color: #C2410C; font-weight: 600; }
</style></head><body>
  <div class="brand">
    <img class="logo" src="${RECEIPT_LOGO}" alt="GR" />
    <p>Proposta de Troca de Cheques <span class="pill">AGUARDANDO APROVAÇÃO</span></p>
  </div>
  <div class="grid">
    <div><b>Cliente</b><br/><span class="v">${clienteNome || "—"}</span></div>
    <div><b>Data da operação</b><br/><span class="v">${dataOperacaoText || isoToBrDate(todayISO())}</span></div>
    <div><b>Quantidade de cheques</b><br/><span class="v">${preview.cheques.length}</span></div>
    <div><b>Taxa aplicada</b><br/><span class="v">${taxaNum.toFixed(2).replace(".", ",")}% ${periodoTaxa === "mensal" ? "ao mês" : "ao dia"} (${tipoJuros})</span></div>
    <div><b>Valor total dos cheques</b><br/><span class="v">${formatBRL(preview.total_bruto)}</span></div>
    <div><b>Juros / Desconto</b><br/><span class="v">${formatBRL(preview.total_juros)}</span></div>
    ${despesaNum > 0 ? `<div><b>Despesa</b><br/><span class="v">${formatBRL(despesaNum)}</span></div><div></div>` : ""}
  </div>
  <div class="total">
    <span class="lbl">Valor líquido a receber</span>
    <span class="val">${formatBRL(liquidoFinal)}</span>
  </div>
  <h2>Detalhamento dos cheques</h2>
  <table>
    <thead><tr><th>#</th><th>Valor</th><th>Juros</th><th>Prazo</th><th>Vencimento</th><th>Líquido</th></tr></thead>
    <tbody>${linhasCheques}</tbody>
  </table>
  ${obsBlock}
  <div class="approval">Você aprova esta proposta?</div>
</body></html>`;
  };

  const gerarPropostaPDF = async () => {
    if (!preview) {
      Alert.alert("Atenção", "Preencha os cheques e a taxa para calcular antes de gerar PDF.");
      return;
    }
    setGeneratingPdf(true);
    try {
      const { uri } = await Print.printToFileAsync({ html: buildPropostaHTML() });
      if (Platform.OS === "web") return;
      const can = await Sharing.isAvailableAsync();
      if (can) {
        await Sharing.shareAsync(uri, {
          mimeType: "application/pdf",
          dialogTitle: "Compartilhar Proposta",
          UTI: "com.adobe.pdf",
        });
      } else {
        Alert.alert("PDF salvo", uri);
      }
    } catch (e: any) {
      Alert.alert("Erro ao gerar PDF", e?.message ?? "Falha");
    } finally {
      setGeneratingPdf(false);
    }
  };

  const enviarPropostaWhatsApp = async () => {
    if (!preview) {
      Alert.alert("Atenção", "Preencha os cheques e a taxa para calcular antes de enviar.");
      return;
    }
    const text = buildPropostaTexto();
    let tel = "";
    if (clienteId) {
      const cli = clientes.find((c) => c.id === clienteId);
      tel = (cli?.telefone || "").replace(/\D/g, "");
    }
    const full = tel ? (tel.length <= 11 ? `55${tel}` : tel) : "";
    const url = full
      ? `https://wa.me/${full}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    try {
      const ok = await Linking.canOpenURL(url);
      if (!ok) throw new Error("WhatsApp não instalado");
      await Linking.openURL(url);
    } catch {
      try {
        await Share.share({ message: text });
      } catch (e: any) {
        Alert.alert("Erro", e?.message ?? "Não foi possível compartilhar.");
      }
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <KeyboardAwareScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        bottomOffset={20}
        showsVerticalScrollIndicator={false}
        testID="nova-scroll"
      >
          <View style={styles.titleRow}>
            <TouchableOpacity onPress={onBack} style={styles.backBtn} testID="back-to-chooser">
              <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Troca de Cheques</Text>
              <Text style={styles.subtitle}>Adicione quantos cheques quiser na operação</Text>
            </View>
          </View>

          {/* Cliente */}
          <View style={styles.card}>
            <Text style={styles.section}>CLIENTE</Text>
            <View style={styles.clientRow}>
              <Ionicons name="person-circle-outline" size={22} color={colors.textSecondary} />
              <TextInput
                style={styles.clientInput}
                value={clienteNome}
                onChangeText={(t) => {
                  setClienteNome(t);
                  setClienteId(null);
                  // Mantém o picker aberto enquanto digita
                  setShowClientPicker(true);
                }}
                onFocus={() => setShowClientPicker(true)}
                placeholder="Digite o nome do cliente..."
                placeholderTextColor={colors.textTertiary}
                autoCorrect={false}
                autoCapitalize="words"
                testID="input-cliente-nome"
              />
              <TouchableOpacity
                onPress={() => setShowClientPicker((v) => !v)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                testID="select-cliente"
              >
                <Ionicons
                  name={showClientPicker ? "chevron-up" : "chevron-down"}
                  size={18}
                  color={colors.textTertiary}
                />
              </TouchableOpacity>
            </View>
            {showClientPicker && (
              <View style={styles.clientList}>
                {clientesFiltrados.length === 0 ? (
                  <Text style={styles.clientEmpty}>
                    Nenhum cliente encontrado com &quot;{clienteNome}&quot;. Continue digitando o nome completo para cadastrar um novo.
                  </Text>
                ) : (
                  <>
                    <Text style={styles.clientCount}>
                      {clientesFiltrados.length} cliente(s)
                      {clienteNome.trim() ? ` · filtro: "${clienteNome}"` : ""}
                    </Text>
                    {clientesFiltrados.slice(0, 8).map((c) => (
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

          {/* Parâmetros */}
          <View style={styles.card}>
            <Text style={styles.section}>PARÂMETROS</Text>

            <Text style={styles.fieldLabel}>Tipo de juros</Text>
            <View style={styles.segmented}>
              <Segment active={tipoJuros === "simples"} onPress={() => setTipoJuros("simples")} label="Simples" testID="seg-simples" />
              <Segment active={tipoJuros === "composto"} onPress={() => setTipoJuros("composto")} label="Composto" testID="seg-composto" />
            </View>

            <View style={{ height: space.md }} />

            <Text style={styles.fieldLabel}>Período da taxa</Text>
            <View style={styles.segmented}>
              <Segment active={periodoTaxa === "mensal"} onPress={() => setPeriodoTaxa("mensal")} label="Mensal" testID="seg-mensal" />
              <Segment active={periodoTaxa === "diaria"} onPress={() => setPeriodoTaxa("diaria")} label="Diária" testID="seg-diaria" />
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

            <Text style={[styles.fieldLabel, { marginTop: space.md }]}>Despesa da operação (opcional)</Text>
            <View style={styles.inputWrap}>
              <Text style={styles.prefix}>R$</Text>
              <TextInput
                style={[styles.input, { paddingLeft: 36 }]}
                value={despesaText}
                onChangeText={(t) => setDespesaText(formatCurrencyInput(t))}
                keyboardType="numeric"
                placeholder="0,00"
                placeholderTextColor={colors.textTertiary}
                testID="input-despesa"
              />
            </View>
          </View>

          {/* Cheques */}
          <View style={styles.card}>
            <View style={styles.sectionRow}>
              <Text style={styles.section}>CHEQUES ({cheques.length})</Text>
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

                  {/* Valor em destaque (linha cheia) */}
                  <Text style={styles.miniLabel}>Valor do cheque</Text>
                  <View style={styles.inputWrap}>
                    <Text style={styles.bigPrefix}>R$</Text>
                    <TextInput
                      style={styles.bigValorInput}
                      value={c.valorText}
                      onChangeText={(t) => updateCheque(idx, { valorText: formatCurrencyInput(t) })}
                      keyboardType="numeric"
                      placeholder="0,00"
                      placeholderTextColor={colors.textTertiary}
                      testID={`input-valor-${idx}`}
                    />
                  </View>

                  {/* Preview logo abaixo do valor */}
                  {previewItem && (
                    <View style={styles.chequePreview}>
                      <Pill label="Dias" value={String(previewItem.dias ?? 0)} />
                      <Pill label="Juros" value={formatBRL(previewItem.juros ?? 0)} danger />
                      <Pill label="Líquido" value={formatBRL(previewItem.liquido ?? 0)} accent />
                    </View>
                  )}

                  {/* Vencimento + Observação */}
                  <View style={styles.rowFields}>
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
                    <View style={{ flex: 1.5 }}>
                      <Text style={styles.miniLabel}>Observação</Text>
                      <TextInput
                        style={styles.input}
                        value={c.observacao}
                        onChangeText={(t) => updateCheque(idx, { observacao: t })}
                        placeholder="ex: Banco, nº, ..."
                        placeholderTextColor={colors.textTertiary}
                        testID={`input-obs-${idx}`}
                      />
                    </View>
                  </View>
                </View>
              );
            })}

            {/* Botão grande de adicionar cheque */}
            <TouchableOpacity style={styles.addCardBtn} onPress={addCheque} testID="add-cheque">
              <Ionicons name="add-circle" size={22} color={colors.primary} />
              <Text style={styles.addCardBtnText}>Adicionar mais um cheque</Text>
            </TouchableOpacity>
          </View>

          {/* Resumo Final */}
          {preview && (
            <View style={styles.resumeCard}>
              <Text style={styles.resumeTitle}>RESUMO DA OPERAÇÃO</Text>

              <View style={styles.resumeRow}>
                <Text style={styles.resumeLabel}>Total dos cheques (sem juros)</Text>
                <Text style={styles.resumeValue} testID="resumo-sem-juros">
                  {formatBRL(totalSemJuros)}
                </Text>
              </View>

              <View style={styles.resumeRow}>
                <Text style={styles.resumeLabel}>Juros aplicados</Text>
                <Text style={[styles.resumeValue, { color: colors.danger }]}>
                  − {formatBRL(totalJuros)}
                </Text>
              </View>

              {despesaNum > 0 && (
                <View style={styles.resumeRow}>
                  <Text style={styles.resumeLabel}>Despesa</Text>
                  <Text style={[styles.resumeValue, { color: colors.warning }]}>
                    − {formatBRL(despesaNum)}
                  </Text>
                </View>
              )}

              <View style={styles.resumeDivider} />

              <View style={styles.resumeRow}>
                <Text style={[styles.resumeLabel, { fontWeight: "700", color: colors.textPrimary }]}>
                  Valor a pagar ao cliente (com juros descontado)
                </Text>
              </View>
              <Text style={styles.resumeBigValue} testID="resumo-com-juros">
                {formatBRL(totalLiquido - despesaNum)}
              </Text>
              <Text style={styles.resumeMeta}>
                {preview.cheques.length} cheque(s) · {preview.dias_medio} dias médios
              </Text>
            </View>
          )}

          {/* Observação para o cliente (vai na proposta WhatsApp/PDF) */}
          <View style={styles.card}>
            <Text style={styles.section}>OBSERVAÇÃO PARA O CLIENTE</Text>
            <Text style={styles.miniLabel}>Aparece na proposta WhatsApp e no PDF</Text>
            <TextInput
              style={[styles.input, { minHeight: 60, textAlignVertical: "top", marginTop: 6 }]}
              value={obsCliente}
              onChangeText={setObsCliente}
              placeholder="ex: Pagamento via PIX, retirada na sexta..."
              placeholderTextColor={colors.textTertiary}
              multiline
              testID="input-obs-cliente"
            />
          </View>

          {/* Observações internas */}
          <View style={styles.card}>
            <Text style={styles.section}>OBSERVAÇÕES INTERNAS</Text>
            <TextInput
              style={[styles.input, { minHeight: 60, textAlignVertical: "top" }]}
              value={observacoes}
              onChangeText={setObservacoes}
              placeholder="Notas internas (não aparecem para o cliente)"
              placeholderTextColor={colors.textTertiary}
              multiline
              testID="input-observacoes"
            />
          </View>

          <View style={{ height: 20 }} />

          {/* Footer (rola junto com o conteúdo pra não tampar) */}
          <View style={styles.footer}>
          <View style={styles.footerStrip}>
            <View style={{ flex: 1 }}>
              <Text style={styles.footerLabel}>Total a pagar</Text>
              <Text style={styles.footerValue}>
                {formatBRL(Math.max(0, totalLiquido - despesaNum))}
              </Text>
            </View>
            {calculating && <ActivityIndicator size="small" color={colors.primary} />}
          </View>

          <View style={styles.actionRowFooter}>
            <TouchableOpacity
              style={[styles.whatsBtn, !preview && { opacity: 0.5 }, { flex: 1 }]}
              disabled={!preview}
              onPress={enviarPropostaWhatsApp}
              testID="btn-enviar-proposta"
            >
              <Ionicons name="logo-whatsapp" size={18} color="#0a0a0a" />
              <Text style={styles.whatsBtnText}>WhatsApp</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.pdfBtn, (!preview || generatingPdf) && { opacity: 0.5 }]}
              disabled={!preview || generatingPdf}
              onPress={gerarPropostaPDF}
              testID="btn-gerar-pdf"
            >
              {generatingPdf ? (
                <ActivityIndicator color={colors.textPrimary} size="small" />
              ) : (
                <>
                  <Ionicons name="document-text-outline" size={18} color={colors.textPrimary} />
                  <Text style={styles.pdfBtnText}>PDF</Text>
                </>
              )}
            </TouchableOpacity>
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
                <Text style={styles.saveBtnText}>Finalizar Operação</Text>
              </>
            )}
          </TouchableOpacity>

          {/* Salvar em rascunho (vale só pelo dia) */}
          <TouchableOpacity
            style={[styles.draftBtn, savingDraft && { opacity: 0.5 }]}
            disabled={savingDraft}
            onPress={saveAsDraft}
            testID="btn-rascunho"
          >
            {savingDraft ? (
              <ActivityIndicator color={colors.warning} />
            ) : (
              <>
                <Ionicons name="bookmark-outline" size={18} color={colors.warning} />
                <Text style={styles.draftBtnText}>
                  {hasDraft ? "Atualizar rascunho" : "Salvar em rascunho"}
                </Text>
              </>
            )}
          </TouchableOpacity>
          {hasDraft && (
            <Text style={styles.draftHint}>
              📌 Rascunho ativo · expira no fim do dia
            </Text>
          )}
          </View>
          <View style={{ height: 40 }} />
      </KeyboardAwareScrollView>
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
    <TouchableOpacity style={[styles.segment, active && styles.segmentActive]} onPress={onPress} testID={testID}>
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
  chooserBox: { padding: space.xl, gap: space.md },
  chooserTitle: { color: colors.textPrimary, fontSize: 28, fontWeight: "700", letterSpacing: -0.5, marginTop: space.lg },
  chooserSubtitle: { color: colors.textSecondary, fontSize: 13, marginBottom: space.lg },
  choiceCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  choiceIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(16,185,129,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  choiceTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  choiceDesc: { color: colors.textTertiary, fontSize: 12, marginTop: 2 },
  draftRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 16,
  },
  draftCard: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: "rgba(245,158,11,0.10)",
    borderColor: "rgba(245,158,11,0.45)",
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.md,
  },
  draftIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(245,158,11,0.15)",
  },
  draftCardTitle: {
    color: colors.warning,
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  draftCardMeta: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: "700",
    marginTop: 2,
  },
  draftCardValor: {
    color: colors.textSecondary,
    fontSize: 12,
    fontFamily: "monospace",
    marginTop: 2,
  },
  draftCardHint: {
    color: colors.textTertiary,
    fontSize: 10,
    marginTop: 4,
  },
  draftDeleteBtn: {
    padding: 6,
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: space.md },
  backBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center", marginLeft: -8 },
  scroll: { padding: space.lg, paddingBottom: space.xl },
  title: { color: colors.textPrimary, fontSize: 26, fontWeight: "700", letterSpacing: -0.5 },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: 4, marginBottom: space.lg },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    marginBottom: space.md,
  },
  section: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1.5, fontWeight: "700", marginBottom: space.md },
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: space.md },
  fieldLabel: { color: colors.textSecondary, fontSize: 12, marginBottom: 6, fontWeight: "500" },
  miniLabel: { color: colors.textTertiary, fontSize: 11, marginBottom: 4, letterSpacing: 0.5, textTransform: "uppercase" },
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
  prefix: { position: "absolute", left: 12, color: colors.textTertiary, fontSize: 14, fontWeight: "600", zIndex: 1 },
  bigPrefix: { position: "absolute", left: 12, color: colors.textTertiary, fontSize: 14, fontWeight: "600", zIndex: 1 },
  bigValorInput: {
    backgroundColor: colors.bg,
    borderColor: "rgba(16,185,129,0.35)",
    borderWidth: 1,
    borderRadius: radius.md,
    paddingLeft: 36,
    paddingRight: 10,
    paddingVertical: 12,
    color: colors.textPrimary,
    fontSize: 15,
    fontFamily: "monospace",
    fontWeight: "700",
    width: "100%",
  },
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
    maxHeight: 220,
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
  chequePreview: { flexDirection: "row", gap: 6, marginTop: space.md },
  pill: {
    flex: 1,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    paddingVertical: 6,
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillLabel: { color: colors.textTertiary, fontSize: 8, letterSpacing: 0.5, textTransform: "uppercase" },
  pillValue: { fontFamily: "monospace", fontSize: 10, fontWeight: "700", marginTop: 2 },
  addCardBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: radius.md,
    borderColor: "rgba(16,185,129,0.4)",
    borderWidth: 1,
    borderStyle: "dashed",
    backgroundColor: "rgba(16,185,129,0.06)",
  },
  addCardBtnText: { color: colors.primary, fontSize: 14, fontWeight: "700" },
  resumeCard: {
    backgroundColor: colors.surface,
    borderColor: "rgba(16,185,129,0.4)",
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    marginBottom: space.md,
  },
  resumeTitle: { color: colors.primary, fontSize: 11, letterSpacing: 1.5, fontWeight: "700", marginBottom: space.md },
  resumeRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 4, gap: 8 },
  resumeLabel: { color: colors.textSecondary, fontSize: 12, flex: 1 },
  resumeValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 12, fontWeight: "700" },
  resumeDivider: { height: 1, backgroundColor: colors.border, marginVertical: space.sm },
  resumeBigValue: { color: colors.primary, fontFamily: "monospace", fontSize: 18, fontWeight: "700", marginTop: 4 },
  resumeMeta: { color: colors.textTertiary, fontSize: 11, marginTop: 6 },
  footer: {
    backgroundColor: "#0A0A0C",
    borderTopColor: colors.border,
    borderTopWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    marginTop: space.md,
  },
  footerStrip: { flexDirection: "row", alignItems: "center", marginBottom: 10 },
  footerLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1.2, textTransform: "uppercase" },
  footerValue: { color: colors.primary, fontFamily: "monospace", fontSize: 18, fontWeight: "700", marginTop: 2 },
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
  draftBtn: {
    marginTop: 10,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: "rgba(245,158,11,0.10)",
  },
  draftBtnText: {
    color: colors.warning,
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  draftHint: {
    color: colors.warning,
    fontSize: 12,
    textAlign: "center",
    marginTop: 6,
  },
  whatsBtn: {
    backgroundColor: "#25D366",
    borderRadius: radius.md,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  whatsBtnText: { color: "#0a0a0a", fontSize: 14, fontWeight: "700" },
  pdfBtn: {
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  pdfBtnText: { color: colors.textPrimary, fontSize: 14, fontWeight: "700" },
  actionRowFooter: { flexDirection: "row", gap: 8, marginBottom: 8 },
});
