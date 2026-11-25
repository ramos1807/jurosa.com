import { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Share, Linking, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { formatBRL } from "@/src/lib/format";
import { localdb } from "@/src/lib/localdb";
import { colors, radius, space } from "@/src/lib/theme";

export default function Relatorio() {
  const router = useRouter();
  const [stats, setStats] = useState<any>(null);
  const [dividas, setDividas] = useState<any>(null);
  const [devedores, setDevedores] = useState<any>(null);
  const [pagas, setPagas] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      // Dados locais (offline) — mesmos totais com juros do Histórico/Devedores
      const [s, di, dv, pg] = await Promise.all([
        localdb.dashboard(),
        localdb.dividas(),
        localdb.devedores(),
        localdb.dividasPagas(),
      ]);
      setStats(s); setDividas(di); setDevedores(dv); setPagas(pg);
    } finally { setLoading(false); }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const buildText = (): string => {
    if (!stats) return "";
    const now = new Date();
    const dataStr = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}/${now.getFullYear()}`;
    return [
      `📊 *RELATÓRIO JUROS - ${dataStr}*`,
      ``,
      `💰 *Saldo disponível:* ${formatBRL(stats.saldo_disponivel)}`,
      `📈 *Valor emprestado (bruto):* ${formatBRL(stats.valor_emprestado_bruto)}`,
      `🏦 *Saldo a receber:* ${formatBRL(stats.saldo_a_receber)}`,
      ``,
      `💵 *Juros do mês:* ${formatBRL(stats.mes_juros)}`,
      `💵 *Juros recebidos (total):* ${formatBRL(stats.juros_recebido_consolidado ?? 0)}`,
      `💰 *A receber hoje (com juros e atraso):* ${formatBRL(dividas?.total_hoje ?? 0)}`,
      `🧾 *Despesas:* ${formatBRL(stats.despesas_total + (stats.mov_despesa || 0))}`,
      ``,
      `⚠️ *Devedores:* ${devedores?.qtd_clientes ?? 0} cliente(s) - ${formatBRL(devedores?.total_devedores ?? 0)}`,
      `📋 *Dívidas em aberto:* ${dividas?.qtd ?? 0} (vencido c/ juros: ${formatBRL(dividas?.total_vencido ?? 0)})`,
      `✅ *Dívidas pagas (histórico):* ${pagas?.qtd ?? 0} - ${formatBRL(pagas?.total ?? 0)}`,
      ``,
      `🔄 *Movimentações*`,
      `  • Aportes: ${formatBRL(stats.mov_aporte)}`,
      `  • Retiradas: ${formatBRL(stats.mov_retirada)}`,
      `  • Despesas: ${formatBRL(stats.mov_despesa)}`,
    ].join("\n");
  };

  const onShare = async () => {
    try { await Share.share({ message: buildText() }); }
    catch (e: any) { Alert.alert("Erro", e?.message ?? "Falha"); }
  };
  const onWhats = async () => {
    const url = `https://wa.me/?text=${encodeURIComponent(buildText())}`;
    try { await Linking.openURL(url); }
    catch (e: any) { Alert.alert("Erro", e?.message ?? "Falha"); }
  };

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.top}>
        <TouchableOpacity onPress={() => router.back()} style={s.iconBtn} testID="rel-back">
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={s.title}>Relatório</Text>
        <View style={{ width: 40 }} />
      </View>

      {loading ? <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}>
          <View style={s.card}>
            <Text style={s.eyebrow}>POSIÇÃO ATUAL</Text>
            <Row label="Saldo disponível" value={formatBRL(stats?.saldo_disponivel ?? 0)} accent={(stats?.saldo_disponivel ?? 0) >= 0} />
            <Row label="Valor emprestado (bruto)" value={formatBRL(stats?.valor_emprestado_bruto ?? 0)} />
            <Row label="Saldo a receber" value={formatBRL(stats?.saldo_a_receber ?? 0)} />
          </View>

          <View style={s.card}>
            <Text style={s.eyebrow}>RECEITAS & DESPESAS</Text>
            <Row label="Juros do mês" value={formatBRL(stats?.mes_juros ?? 0)} accent />
            <Row label="Juros recebidos (total)" value={formatBRL(stats?.juros_recebido_consolidado ?? 0)} accent />
            <Row label="Juros a receber" value={formatBRL(stats?.juros_a_receber_consolidado ?? 0)} warning />
            <Row label="Cheques recebidos" value={`${stats?.cheques_recebidos_qtd ?? 0} · ${formatBRL(stats?.cheques_recebidos_face ?? 0)}`} accent />
            <Row label="Empréstimos quitados" value={`${stats?.emp_quitado_qtd ?? 0} · ${formatBRL(stats?.emp_quitado_total ?? 0)}`} accent />
            <Row label="Despesas (operações)" value={formatBRL(stats?.despesas_total ?? 0)} danger />
            <Row label="Despesas pagas" value={formatBRL(stats?.mov_despesa ?? 0)} danger />
            <Row label="Despesas a pagar" value={formatBRL(stats?.mov_despesa_a_pagar ?? 0)} warning />
            <Row label="Retiradas" value={formatBRL(stats?.mov_retirada ?? 0)} danger />
            <Row label="Aportes" value={formatBRL(stats?.mov_aporte ?? 0)} accent />
          </View>

          <View style={s.card}>
            <Text style={s.eyebrow}>SITUAÇÃO DAS DÍVIDAS</Text>
            <Row label="Devedores" value={`${devedores?.qtd_clientes ?? 0} cliente(s)`} />
            <Row label="Total devido (com juros hoje)" value={formatBRL(devedores?.total_devedores ?? 0)} warning />
            <Row label="A receber hoje (juros e atraso)" value={formatBRL(dividas?.total_hoje ?? 0)} accent />
            <Row label="Dívidas em aberto" value={`${dividas?.qtd ?? 0}`} />
            <Row label="Total vencido (com juros e atraso)" value={formatBRL(dividas?.total_vencido ?? 0)} danger />
            <Row label="Dívidas pagas (histórico)" value={`${pagas?.qtd ?? 0} - ${formatBRL(pagas?.total ?? 0)}`} accent />
          </View>

          <TouchableOpacity style={s.shareBtn} onPress={onShare} testID="rel-share">
            <Ionicons name="share-outline" size={18} color="#0a0a0a" />
            <Text style={s.shareText}>Compartilhar resumo</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.whatsBtn} onPress={onWhats} testID="rel-whats">
            <Ionicons name="logo-whatsapp" size={18} color="#0a0a0a" />
            <Text style={s.shareText}>Enviar por WhatsApp</Text>
          </TouchableOpacity>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function Row({ label, value, accent, danger, warning }: { label: string; value: string; accent?: boolean; danger?: boolean; warning?: boolean }) {
  const c = accent ? colors.primary : danger ? colors.danger : warning ? colors.warning : colors.textPrimary;
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={[s.rowValue, { color: c }]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.md, paddingVertical: space.sm },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md },
  eyebrow: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1.5, fontWeight: "700", marginBottom: space.md },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 8, borderBottomColor: colors.border, borderBottomWidth: 1 },
  rowLabel: { color: colors.textSecondary, fontSize: 13, flex: 1 },
  rowValue: { fontFamily: "monospace", fontSize: 13, fontWeight: "700" },
  shareBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 14, borderRadius: radius.md, backgroundColor: colors.primary, marginTop: space.md },
  whatsBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 14, borderRadius: radius.md, backgroundColor: "#25D366", marginTop: space.md },
  shareText: { color: "#0a0a0a", fontSize: 15, fontWeight: "700" },
});
