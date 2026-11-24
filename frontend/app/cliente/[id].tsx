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
  Share,
  Alert,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { api } from "@/src/lib/api";
import { formatBRL, isoToBrDate } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";
import { RECEIPT_LOGO } from "@/src/lib/receiptLogo";

type Hist = Awaited<ReturnType<typeof api.clienteHistorico>>;

const round2 = (n: number) => Math.round(n * 100) / 100;
const localTodayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const atrasoTxt = (dias: number, mora: number) =>
  mora > 0 ? `${dias}d · +${formatBRL(mora)}` : "—";

const diasAtraso = (iso: string) => {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const v = new Date(`${iso}T00:00:00`);
  return Math.floor((hoje.getTime() - v.getTime()) / 86400000);
};

// Mensagem de cobrança: total devido + itens vencidos e a vencer.
function buildCobranca(h: Hist): string {
  const nome = h.client?.nome || "";
  const itens = [
    ...h.emprestimos
      .filter((e) => e.status === "aberto")
      .map((e) => ({ tipo: "Empréstimo", venc: e.vencimento, base: round2(e.devido - e.mora), mora: e.mora, total: e.devido })),
    ...h.cheques
      .filter((c) => !c.recebido)
      .map((c) => ({ tipo: `Cheque ${c.label.replace(/^Cheque /, "")}`, venc: c.vencimento, base: c.valor, mora: c.mora, total: c.devido })),
  ].sort((a, b) => a.venc.localeCompare(b.venc));

  const hojeBr = isoToBrDate(localTodayISO());
  const L: string[] = ["*GR*", "", `Olá ${nome}, segue o resumo do que está em aberto:`, ""];
  L.push(`*Total devido hoje (${hojeBr}): ${formatBRL(h.resumo.total_devido)}*`);
  if (h.resumo.juros_atraso > 0) L.push(`(inclui ${formatBRL(h.resumo.juros_atraso)} de juros de atraso)`);
  L.push("");
  if (itens.length === 0) {
    L.push("(Nenhum valor em aberto. Obrigado!)");
  } else {
    const vencidos = itens.filter((i) => diasAtraso(i.venc) > 0);
    const aVencer = itens.filter((i) => diasAtraso(i.venc) <= 0);
    if (vencidos.length) {
      L.push("*VENCIDOS*");
      vencidos.forEach((i) => {
        L.push(`• ${i.tipo} — venceu ${isoToBrDate(i.venc)}`);
        L.push(`  ⚠️ *${diasAtraso(i.venc)} dias em atraso*`);
        L.push(`  Valor original: ${formatBRL(i.base)}`);
        L.push(`  Juros de atraso: + ${formatBRL(i.mora)}`);
        L.push(`  *Valor para hoje (${hojeBr}): ${formatBRL(i.total)}*`);
        L.push("");
      });
    }
    if (aVencer.length) {
      L.push("*A VENCER*");
      aVencer.forEach((i) => {
        const d = diasAtraso(i.venc);
        L.push(`• ${i.tipo} — vence ${isoToBrDate(i.venc)}${d === 0 ? " (HOJE)" : ""} — ${formatBRL(i.total)}`);
      });
      L.push("");
    }
  }
  L.push("—", '_"Consagre ao Senhor tudo o que você faz, e os seus planos serão bem-sucedidos."_');
  return L.join("\n").trim();
}

// Extrato em PDF: logo, resumo e tabelas de empréstimos e cheques.
function buildExtratoHTML(h: Hist): string {
  const c = h.client!;
  const r = h.resumo;
  const st = (label: string, cls: string) => `<span class="st ${cls}">${label}</span>`;
  const empRows = h.emprestimos
    .map((e) => `<tr>
      <td>${isoToBrDate(e.data_emprestimo)}</td>
      <td>${isoToBrDate(e.vencimento)}</td>
      <td>${formatBRL(e.valor_principal)}</td>
      <td>${e.taxa}% ${e.periodo_taxa === "mensal" ? "a.m." : "a.d."}</td>
      <td>${formatBRL(e.juros_pago)}</td>
      <td class="late">${e.status === "aberto" ? atrasoTxt(e.dias_atraso, e.mora) : "—"}</td>
      <td><b>${e.status === "aberto" ? formatBRL(e.devido) : "—"}</b></td>
      <td>${e.status === "quitado" ? st("QUITADO", "ok") : e.vencido ? st("VENCIDO", "bad") : st("EM ABERTO", "open")}</td>
    </tr>`)
    .join("");
  const chRows = h.cheques
    .map((ch) => `<tr>
      <td>${ch.label}</td>
      <td>${isoToBrDate(ch.vencimento)}</td>
      <td>${formatBRL(ch.valor)}</td>
      <td>${formatBRL(ch.juros)}</td>
      <td>${formatBRL(ch.juros_pago)}</td>
      <td class="late">${ch.recebido ? "—" : atrasoTxt(ch.dias_atraso, ch.mora)}</td>
      <td><b>${ch.recebido ? "—" : formatBRL(ch.devido)}</b></td>
      <td>${ch.recebido ? st("RECEBIDO", "ok") : ch.vencido ? st("VENCIDO", "bad") : st("EM ABERTO", "open")}</td>
    </tr>`)
    .join("");
  const hoje = isoToBrDate(localTodayISO());
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8" /><title>Extrato GR</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #0f172a; padding: 32px; }
  .brand { text-align: center; }
  .brand .logo { width: 100px; height: 100px; border-radius: 14px; display: block; margin: 0 auto; }
  .brand p { color: #475569; margin: 6px 0 20px; font-size: 14px; }
  .cli { border-top: 1px solid #e2e8f0; border-bottom: 1px solid #e2e8f0; padding: 12px 0; margin-bottom: 16px; font-size: 14px; }
  .cli b { font-size: 17px; }
  .boxes { display: flex; gap: 10px; margin-bottom: 20px; }
  .box { flex: 1; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; }
  .box .l { font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: .5px; }
  .box .v { font-size: 18px; font-weight: 700; font-family: ui-monospace, Menlo, monospace; margin-top: 4px; }
  .box.main { background: #FFF4EF; border-color: #FF6B35; }
  .box.main .v { color: #C2410C; }
  .box.bad { border-color: #DC2626; background: #FEF2F2; }
  .box.bad .v { color: #DC2626; }
  td.late { color: #DC2626; }
  h2 { font-size: 13px; letter-spacing: 1px; color: #334155; margin: 18px 0 8px; text-transform: uppercase; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: left; padding: 8px 6px; border-bottom: 1px solid #e2e8f0; }
  th { background: #F1F5F9; color: #334155; font-size: 10px; text-transform: uppercase; }
  td { font-family: ui-monospace, Menlo, monospace; }
  .st { font-family: -apple-system, Arial, sans-serif; font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 99px; border: 1px solid; }
  .st.ok { color: #059669; border-color: #059669; }
  .st.bad { color: #DC2626; border-color: #DC2626; }
  .st.open { color: #C2410C; border-color: #FF6B35; }
  .none { color: #64748b; font-size: 13px; }
  .foot { margin-top: 26px; color: #64748b; text-align: center; font-size: 12px; }
</style></head><body>
  <div class="brand">
    <img class="logo" src="${RECEIPT_LOGO}" alt="GR" />
    <p>Extrato do Cliente · emitido em ${hoje}</p>
  </div>
  <div class="cli"><b>${c.nome}</b><br/>${c.cpf ? `CPF: ${c.cpf}` : ""}${c.cpf && c.telefone ? " · " : ""}${c.telefone ? `Tel: ${c.telefone}` : ""}</div>
  <div class="boxes">
    <div class="box main"><div class="l">Total devido</div><div class="v">${formatBRL(r.total_devido)}</div></div>
    <div class="box"><div class="l">Juros pagos</div><div class="v">${formatBRL(r.juros_pagos)}</div></div>
    <div class="box"><div class="l">Juros a receber</div><div class="v">${formatBRL(r.juros_a_receber)}</div></div>
    ${r.juros_atraso > 0 ? `<div class="box bad"><div class="l">Juros de atraso</div><div class="v">${formatBRL(r.juros_atraso)}</div></div>` : ""}
  </div>
  <h2>Empréstimos (${r.emp_qtd})</h2>
  ${h.emprestimos.length ? `<table><thead><tr><th>Data</th><th>Vencimento</th><th>Valor</th><th>Taxa</th><th>Juros pagos</th><th>Atraso</th><th>Deve</th><th>Status</th></tr></thead><tbody>${empRows}</tbody></table>` : `<p class="none">Nenhum empréstimo</p>`}
  <h2>Cheques (${r.cheques_qtd})</h2>
  ${h.cheques.length ? `<table><thead><tr><th>Cheque</th><th>Vencimento</th><th>Valor</th><th>Juros</th><th>Juros pagos</th><th>Atraso</th><th>Deve</th><th>Status</th></tr></thead><tbody>${chRows}</tbody></table>` : `<p class="none">Nenhum cheque</p>`}
  <p class="foot">GR · Obrigado pela preferência.</p>
</body></html>`;
}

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
  const [pdfBusy, setPdfBusy] = useState(false);

  const onCobrar = async () => {
    if (!data) return;
    const text = buildCobranca(data);
    const full = tel ? (tel.length <= 11 ? `55${tel}` : tel) : "";
    const msg = encodeURIComponent(text);
    const url = full ? `https://wa.me/${full}?text=${msg}` : `https://wa.me/?text=${msg}`;
    try {
      const ok = await Linking.canOpenURL(url);
      if (!ok) throw new Error("WhatsApp não instalado");
      await Linking.openURL(url);
    } catch {
      try {
        await Share.share({ message: text });
      } catch {
        Alert.alert("Erro", "Não foi possível abrir o WhatsApp.");
      }
    }
  };

  const onExtrato = async () => {
    if (!data?.client) return;
    setPdfBusy(true);
    try {
      const html = buildExtratoHTML(data);
      if (Platform.OS === "web") {
        // Navegador: abre o extrato numa nova aba pra imprimir/salvar em PDF.
        const w = (globalThis as any).open?.("", "_blank");
        if (w) {
          w.document.write(html);
          w.document.close();
        }
        return;
      }
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: "application/pdf",
          dialogTitle: "Enviar extrato",
          UTI: "com.adobe.pdf",
        });
      } else {
        Alert.alert("PDF salvo", uri);
      }
    } catch (e: any) {
      Alert.alert("Erro ao gerar PDF", e?.message ?? "Falha");
    } finally {
      setPdfBusy(false);
    }
  };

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
            {(r?.juros_atraso ?? 0) > 0 && (
              <Text style={[s.lateText, { marginTop: 6 }]} testID="hist-juros-atraso">
                ⚠️ Inclui {formatBRL(r?.juros_atraso ?? 0)} de juros de atraso
              </Text>
            )}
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

          {/* Ações: cobrança e extrato */}
          <View style={s.actions}>
            <TouchableOpacity style={s.waAction} onPress={onCobrar} testID="hist-cobrar">
              <Ionicons name="logo-whatsapp" size={20} color="#0a0a0a" />
              <Text style={s.waActionText}>Cobrar no WhatsApp</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.pdfAction} onPress={onExtrato} disabled={pdfBusy} testID="hist-extrato">
              {pdfBusy ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <>
                  <Ionicons name="document-text-outline" size={20} color={colors.primary} />
                  <Text style={s.pdfActionText}>Extrato PDF</Text>
                </>
              )}
            </TouchableOpacity>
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
                {e.mora > 0 && (
                  <Text style={s.lateText} testID={`hist-emp-mora-${e.emp_id}`}>
                    ⚠️ Atraso {e.dias_atraso} dias: + {formatBRL(e.mora)} de juros
                  </Text>
                )}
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
                {ch.mora > 0 && (
                  <Text style={s.lateText} testID={`hist-cheque-mora-${ch.op_id}-${ch.idx}`}>
                    ⚠️ Atraso {ch.dias_atraso} dias: + {formatBRL(ch.mora)} · Deve {formatBRL(ch.devido)}
                  </Text>
                )}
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
  lateText: { color: colors.danger, fontSize: 13, fontWeight: "700", marginTop: 2 },
  chip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  actions: { flexDirection: "row", gap: space.sm },
  waAction: { flex: 1.3, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", minHeight: 50, borderRadius: radius.pill, backgroundColor: "#25D366" },
  waActionText: { color: "#0a0a0a", fontSize: 15, fontWeight: "800" },
  pdfAction: { flex: 1, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", minHeight: 50, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.primary },
  pdfActionText: { color: colors.primary, fontSize: 15, fontWeight: "700" },
  chipText: { fontSize: 11, fontWeight: "800", letterSpacing: 0.5 },
});
