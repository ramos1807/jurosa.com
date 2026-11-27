import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from "react-native";
import { KeyboardAvoidingView as KbAvoid } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { api, getAuthToken } from "@/src/lib/api";
import { useAuth } from "@/src/lib/auth";
import { formatBRL, formatCurrencyInput, parseBRL } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";
import { storage } from "@/src/utils/storage";

const HIDE_VALUES_KEY = "painel_hide_values_v1";

type Stats = {
  valor_emprestado_bruto: number;
  saldo_disponivel: number;
  mes_juros: number;
  mov_aporte: number;
  mov_retirada: number;
  mov_despesa: number;
  juros_total: number;
  saldo_a_receber: number;
  cheques_qtd: number;
  emprestimos_abertos: number;
  valor_a_receber_bruto: number;
  juros_total_consolidado: number;
  juros_recebido_consolidado: number;
  juros_a_receber_consolidado: number;
  cheques_juros: number;
  emprestimos_juros: number;
  juros_atraso_total?: number;
  juros_atraso_pendente?: number;
  cheques_juros_atraso?: number;
  emprestimos_juros_atraso?: number;
};

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;

export default function Dashboard() {
  const router = useRouter();
  const [stats, setStats] = useState<Stats | null>(null);
  const [devTotal, setDevTotal] = useState(0);
  const [devQtd, setDevQtd] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showMov, setShowMov] = useState<null | "retirada" | "despesa" | "aporte">(null);
  const [movValor, setMovValor] = useState("");
  const [movDesc, setMovDesc] = useState("");
  const [movSaving, setMovSaving] = useState(false);
  const [hideValues, setHideValues] = useState(false);
  const [resumo, setResumo] = useState<{
    cheques_hoje: number;
    emprestimos_hoje: number;
    despesas_hoje: number;
    total_a_receber: number;
    total_a_pagar: number;
  } | null>(null);

  // Carrega preferência de ocultar valores
  useFocusEffect(
    useCallback(() => {
      (async () => {
        const v = await storage.getItem(HIDE_VALUES_KEY, false);
        setHideValues(!!v);
      })();
    }, []),
  );

  const toggleHide = async () => {
    const next = !hideValues;
    setHideValues(next);
    await storage.setItem(HIDE_VALUES_KEY, next);
  };

  // Wrapper p/ formatar valores respeitando a preferência
  const fmt = (v: number | null | undefined) =>
    hideValues ? "R$ ••••••" : formatBRL(v ?? 0);

  const load = useCallback(async () => {
    try {
      const [s, d] = await Promise.all([api.dashboard() as any, api.devedores()]);
      setStats(s);
      setDevTotal(d.total_devedores);
      setDevQtd(d.qtd_clientes);
    } catch (e) {
      console.warn(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Resumo do dia — modo offline: nenhum servidor pra buscar, nada a mostrar.
  const loadResumo = useCallback(async (_userId: string) => {
    setResumo(null);
  }, []);

  const { user, signOut } = useAuth();

  useFocusEffect(useCallback(() => {
    load();
    if (user?.id) loadResumo(user.id);
  }, [load, loadResumo, user?.id]));
  const onLogout = () => {
    // Modo offline: sem conta pra sair. Oferece backup/importar.
    Alert.alert("Backup", "Escolha uma ação", [
      { text: "📤 Exportar dados", onPress: async () => {
          try { const { exportBackup } = await import("@/src/lib/backup"); await exportBackup(); }
          catch (e: any) { Alert.alert("Erro", e?.message || "Falha ao exportar"); }
        } },
      { text: "📥 Importar dados", onPress: () => {
          Alert.alert("Atenção", "Importar vai SUBSTITUIR todos os dados atuais pelo conteúdo do arquivo. Continuar?", [
            { text: "Cancelar", style: "cancel" },
            { text: "Substituir", style: "destructive", onPress: async () => {
                try {
                  const { importBackup } = await import("@/src/lib/backup");
                  const r = await importBackup();
                  if (r) { Alert.alert("Pronto!", `Importado: ${r.clients} clientes, ${r.operations} operações, ${r.emprestimos} empréstimos.`); load(); }
                } catch (e: any) { Alert.alert("Erro", e?.message || "Falha ao importar"); }
              } },
          ]);
        } },
      { text: "Cancelar", style: "cancel" },
    ]);
  };

  const saveMov = async () => {
    const valor = parseBRL(movValor);
    if (!showMov || !valor) { Alert.alert("Atenção", "Informe um valor."); return; }
    setMovSaving(true);
    try {
      await api.criarMovimento({ tipo: showMov, valor, descricao: movDesc, pago: true });
      setMovValor(""); setMovDesc(""); setShowMov(null);
      await load();
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally { setMovSaving(false); }
  };

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={colors.primary} />}
      >
        <View style={s.header}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrow}>GR · PAINEL</Text>
              <Text style={s.h1}>Painel</Text>
              {user && (
                <Text style={{ color: user.is_admin ? colors.warning : colors.textTertiary, fontSize: 12, marginTop: 2, fontWeight: user.is_admin ? "700" : "400" as any }} numberOfLines={1}>
                  {user.name}
                  {" · "}
                  {user.is_admin
                    ? "DONO · Acesso Vitalício"
                    : user.plan_status === "trial"
                    ? "Período grátis"
                    : user.plan_status === "expired"
                    ? "Plano expirado"
                    : "Plano ativo"}
                </Text>
              )}
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TouchableOpacity
                onPress={toggleHide}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: hideValues ? colors.warning : colors.border,
                }}
                testID="btn-toggle-hide"
              >
                <Ionicons
                  name={hideValues ? "eye-off-outline" : "eye-outline"}
                  size={20}
                  color={hideValues ? colors.warning : colors.textSecondary}
                />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => router.push("/seguranca")}
                hitSlop={4}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
                testID="btn-seguranca"
              >
                <Ionicons name="lock-closed-outline" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={onLogout}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
                testID="btn-backup"
              >
                <Ionicons name="cloud-upload-outline" size={20} color={colors.primary} />
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {loading ? <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} /> : (
        <>
          {/* Banner Premium / Trial */}
          {user && !user.is_admin && user.plan_status !== "owner" && (
            <TouchableOpacity
              style={[
                s.premiumBanner,
                user.plan_status === "expired" && { borderColor: colors.danger, backgroundColor: "rgba(239,68,68,0.10)" },
                user.plan_status === "active" && { borderColor: "rgba(16,185,129,0.4)", backgroundColor: "rgba(16,185,129,0.08)" },
              ]}
              onPress={() => router.push("/premium")}
              activeOpacity={0.85}
              testID="dash-premium-banner"
            >
              <View style={[
                s.premiumIcon,
                user.plan_status === "expired" && { backgroundColor: "rgba(239,68,68,0.15)" },
                user.plan_status === "active" && { backgroundColor: "rgba(16,185,129,0.15)" },
              ]}>
                <Ionicons
                  name={user.plan_status === "active" ? "diamond" : user.plan_status === "expired" ? "alert-circle" : "time"}
                  size={20}
                  color={user.plan_status === "active" ? colors.primary : user.plan_status === "expired" ? colors.danger : colors.warning}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.premiumTitle}>
                  {user.plan_status === "active"
                    ? "Premium ativo"
                    : user.plan_status === "expired"
                    ? "Seu acesso expirou"
                    : "Você está no período grátis"}
                </Text>
                <Text style={s.premiumSubtitle}>
                  {user.plan_status === "active"
                    ? "Toque para gerenciar"
                    : user.plan_status === "expired"
                    ? "Toque para assinar Premium e continuar"
                    : "Aproveite os 7 dias grátis · Toque para assinar"}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
            </TouchableOpacity>
          )}

          {/* Resumo do dia (push em background + banner ao abrir) */}
          {resumo && (
            <View style={s.resumoBanner} testID="resumo-dia-banner">
              <View style={s.resumoIcon}>
                <Ionicons name="today" size={20} color={colors.warning} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.resumoTitle}>Resumo do dia</Text>
                <Text style={s.resumoBody}>
                  {[
                    resumo.cheques_hoje > 0 ? `${resumo.cheques_hoje} cheque${resumo.cheques_hoje > 1 ? "s" : ""}` : "",
                    resumo.emprestimos_hoje > 0 ? `${resumo.emprestimos_hoje} empréstimo${resumo.emprestimos_hoje > 1 ? "s" : ""}` : "",
                    resumo.despesas_hoje > 0 ? `${resumo.despesas_hoje} despesa${resumo.despesas_hoje > 1 ? "s" : ""}` : "",
                  ].filter(Boolean).join(" · ")}
                </Text>
                <View style={{ flexDirection: "row", gap: 14, marginTop: 4 }}>
                  {resumo.total_a_receber > 0 && (
                    <Text style={[s.resumoValor, { color: colors.primary }]}>
                      A receber: {fmt(resumo.total_a_receber)}
                    </Text>
                  )}
                  {resumo.total_a_pagar > 0 && (
                    <Text style={[s.resumoValor, { color: colors.danger }]}>
                      A pagar: {fmt(resumo.total_a_pagar)}
                    </Text>
                  )}
                </View>
              </View>
            </View>
          )}

          {/* Saldo disponível */}
          <View style={[s.bigCard, { borderColor: (stats?.saldo_disponivel ?? 0) >= 0 ? "rgba(16,185,129,0.4)" : "rgba(239,68,68,0.4)" }]} testID="card-saldo-disponivel">
            <Text style={s.eyebrowSmall}>SALDO DISPONÍVEL PARA EMPRÉSTIMO</Text>
            <Text style={[s.bigValue, { color: (stats?.saldo_disponivel ?? 0) >= 0 ? colors.primary : colors.danger }]} testID="saldo-disponivel">
              {fmt(stats?.saldo_disponivel ?? 0)}
            </Text>
            <Text style={s.hint}>Entradas reais − saídas reais (capital fica negativo até cliente pagar)</Text>

            <View style={s.actRow}>
              <TouchableOpacity style={[s.actBtn, { backgroundColor: "rgba(239,68,68,0.10)", borderColor: "rgba(239,68,68,0.3)" }]} onPress={() => setShowMov("retirada")} testID="btn-retirada">
                <Ionicons name="arrow-up-circle" size={18} color={colors.danger} />
                <Text style={[s.actText, { color: colors.danger }]}>Retirada</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.actBtn, { backgroundColor: "rgba(245,158,11,0.10)", borderColor: "rgba(245,158,11,0.3)" }]} onPress={() => setShowMov("despesa")} testID="btn-despesa">
                <Ionicons name="receipt" size={18} color={colors.warning} />
                <Text style={[s.actText, { color: colors.warning }]}>Despesa</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.actBtn, { backgroundColor: "rgba(16,185,129,0.10)", borderColor: "rgba(16,185,129,0.3)" }]} onPress={() => setShowMov("aporte")} testID="btn-aporte">
                <Ionicons name="arrow-down-circle" size={18} color={colors.primary} />
                <Text style={[s.actText, { color: colors.primary }]}>Aporte</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* RESUMO FINANCEIRO (unificado: Saldo + Capital na rua + A receber) */}
          <View style={[s.card, { borderColor: "rgba(16,185,129,0.35)", backgroundColor: "rgba(16,185,129,0.06)" }]} testID="card-resumo">
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={s.eyebrowSmall}>PATRIMÔNIO TOTAL</Text>
              <Ionicons name="wallet" size={24} color={colors.primary} />
            </View>
            <Text style={[s.midValue, { color: colors.primary, fontSize: 26 }]} testID="patrimonio-total">
              {fmt(((stats?.saldo_disponivel ?? 0) + (stats?.valor_a_receber_bruto ?? 0)))}
            </Text>
            <Text style={s.hint}>Disponível em caixa + A receber dos clientes</Text>

            <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 12 }} />

            {/* Linha 1: Disponível em caixa */}
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                <Ionicons name="cash" size={18} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: "600" }}>Disponível em caixa</Text>
                  <Text style={s.hint}>Entradas reais − saídas reais</Text>
                </View>
              </View>
              <Text style={{ color: colors.primary, fontFamily: "monospace", fontSize: 15, fontWeight: "700" }} testID="saldo-caixa">
                {fmt(stats?.saldo_disponivel ?? 0)}
              </Text>
            </View>

            {/* Linha 2: Capital na rua */}
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                <Ionicons name="trending-up" size={18} color={colors.textSecondary} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: "600" }}>Capital na rua</Text>
                  <Text style={s.hint}>{((stats as any)?.cheques_aberto_qtd ?? 0)} cheque(s) · {(stats?.emprestimos_abertos ?? 0)} empréstimo(s)</Text>
                </View>
              </View>
              <Text style={{ color: colors.textSecondary, fontFamily: "monospace", fontSize: 15, fontWeight: "700" }} testID="valor-emprestado-bruto">
                {fmt(stats?.valor_emprestado_bruto ?? 0)}
              </Text>
            </View>

            {/* Linha 3: A receber (já inclui o capital) */}
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                <Ionicons name="time" size={18} color={colors.warning} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: "600" }}>A receber (capital + juros)</Text>
                  <Text style={s.hint}>Inclui mora dos vencidos</Text>
                </View>
              </View>
              <Text style={{ color: colors.warning, fontFamily: "monospace", fontSize: 15, fontWeight: "700" }} testID="a-receber-bruto">
                {fmt(stats?.valor_a_receber_bruto ?? 0)}
              </Text>
            </View>
          </View>

          {/* Juros Consolidado (Cheques + Empréstimos) */}
          <TouchableOpacity
            style={s.card}
            onPress={() => router.push("/juros-recebidos")}
            testID="card-juros-consolidado"
            activeOpacity={0.85}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={s.eyebrowSmall}>JUROS TOTAL (CHEQUES + EMPRÉSTIMOS)</Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </View>
            <Text style={[s.midValue, { color: colors.primary }]} testID="juros-consolidado">
              {fmt(stats?.juros_total_consolidado ?? 0)}
            </Text>
            <View style={{ flexDirection: "row", gap: 12, marginTop: 6, flexWrap: "wrap" }}>
              <View style={{ flex: 1, minWidth: 110 }}>
                <Text style={s.hint}>✓ Recebido</Text>
                <Text style={{ color: colors.primary, fontFamily: "monospace", fontSize: 13, fontWeight: "700" }}>
                  {fmt(stats?.juros_recebido_consolidado ?? 0)}
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 110 }}>
                <Text style={s.hint}>⌛ A receber</Text>
                <Text style={{ color: colors.warning, fontFamily: "monospace", fontSize: 13, fontWeight: "700" }}>
                  {fmt(stats?.juros_a_receber_consolidado ?? 0)}
                </Text>
              </View>
            </View>
            <Text style={[s.hint, { marginTop: 6 }]}>
              Cheques: {fmt(stats?.cheques_juros ?? 0)} · Empréstimos: {fmt(stats?.emprestimos_juros ?? 0)} · Toque pra ver por mês
            </Text>
            {(stats?.juros_atraso_pendente ?? 0) > 0.01 && (
              <View style={{ marginTop: 8, padding: 8, borderRadius: 8, backgroundColor: "rgba(239,68,68,0.08)", borderColor: "rgba(239,68,68,0.25)", borderWidth: 1 }}>
                <Text style={{ color: colors.danger, fontSize: 11, fontWeight: "700" }}>
                  ⚠️ Juros de mora pendente: {fmt(stats?.juros_atraso_pendente ?? 0)}
                </Text>
                <Text style={{ color: colors.textTertiary, fontSize: 10, marginTop: 2 }}>
                  Acumulado das dívidas vencidas (descontando o que já foi recebido)
                </Text>
              </View>
            )}
          </TouchableOpacity>

          {/* Juros do mês */}
          <TouchableOpacity style={s.card} onPress={() => router.push("/juros-mensal")} testID="dash-juros-mes-card" activeOpacity={0.8}>
            <Text style={s.eyebrowSmall}>JUROS DO MÊS</Text>
            <Text style={[s.midValue, { color: colors.primary }]} testID="juros-mes">
              {fmt(stats?.mes_juros ?? 0)}
            </Text>
            <Text style={s.hint}>Cheques + empréstimos feitos no mês · toque pra ver mês a mês</Text>
          </TouchableOpacity>

          {/* Este mês: juros recebidos x despesas */}
          <TouchableOpacity style={s.card} onPress={() => router.push("/resumo-mensal")} testID="dash-este-mes-card" activeOpacity={0.8}>
            <Text style={s.eyebrowSmall}>ESTE MÊS · CAIXA</Text>
            <View style={{ flexDirection: "row", gap: 12, marginTop: 6 }}>
              <View style={{ flex: 1 }}>
                <Text style={s.hint}>✓ Juros recebidos</Text>
                <Text style={[s.midValue, { color: colors.success }]} testID="mes-juros-recebidos">
                  {fmt((stats as any)?.mes_juros_recebidos ?? 0)}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.hint}>− Despesas do mês</Text>
                <Text style={[s.midValue, { color: colors.danger }]} testID="mes-despesas">
                  {fmt((stats as any)?.mes_despesas ?? 0)}
                </Text>
              </View>
            </View>
            <Text style={[s.hint, { marginTop: 6 }]} testID="mes-resultado">
              Resultado: {fmt((stats as any)?.mes_resultado ?? 0)} · toque pra ver mês a mês
            </Text>
          </TouchableOpacity>

          {/* Devedores */}
          <TouchableOpacity style={s.devCard} onPress={() => router.push("/devedores")} testID="dash-devedores-card" activeOpacity={0.8}>
            <View style={s.devIcon}>
              <Ionicons name="alert-circle" size={18} color={colors.warning} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrowSmall}>DEVEDORES</Text>
              <Text style={s.devValue}>{fmt(devTotal)}</Text>
              <Text style={s.hint}>{devQtd} cliente(s)</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          {/* Dívidas Pagas */}
          <TouchableOpacity
            style={[s.devCard, { borderColor: "rgba(16,185,129,0.3)" }]}
            onPress={() => router.push("/dividas-pagas")}
            testID="dash-pagas-card"
            activeOpacity={0.8}
          >
            <View style={[s.devIcon, { backgroundColor: "rgba(16,185,129,0.12)" }]}>
              <Ionicons name="checkmark-circle" size={18} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrowSmall}>DÍVIDAS PAGAS</Text>
              <Text style={[s.devValue, { color: colors.primary }]}>Ver histórico</Text>
              <Text style={s.hint}>Cheques recebidos + empréstimos quitados</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          {/* Painel Admin / Plano — desativados no modo free. Pra reativar, troque BILLING_UI=true. */}
          {false && user?.is_admin && (
            <TouchableOpacity
              style={[s.devCard, { borderColor: "rgba(245,158,11,0.4)" }]}
              onPress={() => router.push("/admin")}
              testID="dash-admin-card"
              activeOpacity={0.8}
            >
              <View style={[s.devIcon, { backgroundColor: "rgba(245,158,11,0.15)" }]}>
                <Ionicons name="shield-checkmark" size={18} color={colors.warning} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.eyebrowSmall}>PAINEL ADMIN · DONO</Text>
                <Text style={[s.devValue, { color: colors.warning }]}>Gerenciar SaaS</Text>
                <Text style={s.hint}>Confirmar pagamentos · ver usuários</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
            </TouchableOpacity>
          )}

          {false && (
          <TouchableOpacity
            style={[s.devCard, { borderColor: "rgba(16,185,129,0.3)" }]}
            onPress={() => router.push("/plano")}
            testID="dash-plano-card"
            activeOpacity={0.8}
          >
            <View style={[s.devIcon, { backgroundColor: "rgba(16,185,129,0.12)" }]}>
              <Ionicons name="card" size={18} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrowSmall}>MEU PLANO</Text>
              <Text style={[s.devValue, { color: colors.primary }]}>
                {user?.plan_status === "active"
                  ? "Plano Ativo"
                  : user?.plan_status === "trial"
                  ? "Trial Grátis (7 dias)"
                  : "Renovar Plano"}
              </Text>
              <Text style={s.hint}>R$ 49,99/mês · pague via Pix</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>
          )}

          {/* Despesas (cadastro com vencimento e botão pago) */}
          <TouchableOpacity
            style={[s.devCard, { borderColor: "rgba(245,158,11,0.3)" }]}
            onPress={() => router.push("/despesas")}
            testID="dash-despesas-card"
            activeOpacity={0.8}
          >
            <View style={[s.devIcon, { backgroundColor: "rgba(245,158,11,0.12)" }]}>
              <Ionicons name="receipt" size={18} color={colors.warning} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrowSmall}>DESPESAS</Text>
              <Text style={[s.devValue, { color: colors.warning }]}>Gerenciar contas</Text>
              <Text style={s.hint}>Cadastrar com vencimento · marcar como pago</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          {/* Bloco de notas */}
          <TouchableOpacity
            style={[s.devCard, { borderColor: "rgba(59,130,246,0.3)" }]}
            onPress={() => router.push("/notas")}
            testID="dash-notas-card"
            activeOpacity={0.8}
          >
            <View style={[s.devIcon, { backgroundColor: "rgba(59,130,246,0.12)" }]}>
              <Ionicons name="document-text" size={18} color="#3B82F6" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrowSmall}>BLOCO DE NOTAS</Text>
              <Text style={[s.devValue, { color: "#3B82F6" }]}>Minhas anotações</Text>
              <Text style={s.hint}>Lembretes rápidos · cores · fixar no topo</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          {/* Relatório */}
          <TouchableOpacity
            style={[s.devCard, { borderColor: "rgba(16,185,129,0.25)" }]}
            onPress={() => router.push("/relatorio")}
            testID="dash-relatorio-card"
            activeOpacity={0.8}
          >
            <View style={[s.devIcon, { backgroundColor: "rgba(16,185,129,0.12)" }]}>
              <Ionicons name="document-text" size={18} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrowSmall}>RELATÓRIO</Text>
              <Text style={[s.devValue, { color: colors.primary }]}>Ver resumo completo</Text>
              <Text style={s.hint}>Compartilhe por WhatsApp ou outros apps</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          {/* Movimentações resumo */}
          <TouchableOpacity
            style={s.card}
            onPress={() => router.push("/movimentos")}
            testID="dash-movs-card"
            activeOpacity={0.85}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={s.eyebrowSmall}>MOVIMENTAÇÕES</Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </View>
            <View style={s.movRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.movLabel}>Aportes</Text>
                <Text style={[s.movValue, { color: colors.primary }]}>{fmt(stats?.mov_aporte ?? 0)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.movLabel}>Retiradas</Text>
                <Text style={[s.movValue, { color: colors.danger }]}>{fmt(stats?.mov_retirada ?? 0)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.movLabel}>Despesas</Text>
                <Text style={[s.movValue, { color: colors.warning }]}>{fmt(stats?.mov_despesa ?? 0)}</Text>
              </View>
            </View>
            <Text style={[s.hint, { marginTop: 8 }]}>Toque pra ver, editar ou excluir aportes/retiradas</Text>
          </TouchableOpacity>
        </>)}
      </ScrollView>

      {/* Modal de movimento */}
      <Modal visible={!!showMov} animationType="slide" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={() => setShowMov(null)}>
        <KbAvoid behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={16} style={{ flex: 1, justifyContent: "flex-end" }}>
          <TouchableOpacity style={s.backdrop} onPress={() => setShowMov(null)} />
          <ScrollView
            style={{ flexGrow: 0, maxHeight: "90%" }}
            contentContainerStyle={s.sheet}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            testID="mov-sheet"
          >
            <View style={s.drag} />
            <Text style={s.sheetTitle}>
              {showMov === "retirada" ? "Registrar retirada" : showMov === "despesa" ? "Registrar despesa" : "Registrar aporte"}
            </Text>
            <Text style={s.fieldLabel}>Valor</Text>
            <View style={{ position: "relative", justifyContent: "center" }}>
              <Text style={s.prefix}>R$</Text>
              <TextInput
                style={s.input}
                value={movValor}
                onChangeText={(t) => setMovValor(formatCurrencyInput(t))}
                keyboardType="numeric"
                placeholder="0,00"
                placeholderTextColor={colors.textTertiary}
                testID="mov-valor"
              />
            </View>
            <Text style={s.fieldLabel}>Descrição (opcional)</Text>
            <TextInput
              style={[s.input, { paddingLeft: 12 }]}
              value={movDesc}
              onChangeText={setMovDesc}
              placeholder="ex: combustível, salário..."
              placeholderTextColor={colors.textTertiary}
              testID="mov-desc"
            />
            <TouchableOpacity
              style={[s.saveBtn, movSaving && { opacity: 0.6 }]}
              onPress={saveMov}
              disabled={movSaving}
              testID="mov-salvar"
            >
              {movSaving ? <ActivityIndicator color="#0a0a0a" /> : <Text style={s.saveBtnText}>Confirmar</Text>}
            </TouchableOpacity>
          </ScrollView>
        </KbAvoid>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  premiumBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "rgba(245,158,11,0.10)",
    borderColor: "rgba(245,158,11,0.40)",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginHorizontal: 16,
    marginBottom: 12,
  },
  premiumIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(245,158,11,0.16)",
  },
  premiumTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: "800", letterSpacing: 0.3 },
  premiumSubtitle: { color: colors.textSecondary, fontSize: 11, marginTop: 2 },
  resumoBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "rgba(245,158,11,0.10)",
    borderColor: "rgba(245,158,11,0.40)",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginHorizontal: 16,
    marginBottom: 12,
  },
  resumoIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(245,158,11,0.16)",
  },
  resumoTitle: { color: colors.warning, fontSize: 12, fontWeight: "800", letterSpacing: 0.5 },
  resumoBody: { color: colors.textPrimary, fontSize: 13, fontWeight: "700", marginTop: 2 },
  resumoValor: { fontFamily: "monospace", fontSize: 12, fontWeight: "700" },
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { padding: space.lg, paddingBottom: space.sm },
  eyebrow: { color: colors.primary, fontSize: 12, letterSpacing: 2, fontWeight: "700" },
  eyebrowSmall: { color: colors.textTertiary, fontSize: 12, letterSpacing: 1.5, fontWeight: "700" },
  h1: { color: colors.textPrimary, fontSize: 30, fontWeight: "700", letterSpacing: -0.5, marginTop: 4 },
  bigCard: { marginHorizontal: space.lg, marginBottom: space.md, padding: space.xl, backgroundColor: colors.surface, borderWidth: 1, borderRadius: radius.xl },
  bigValue: { fontFamily: "monospace", fontSize: 26, fontWeight: "700", marginTop: 6 },
  midValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 20, fontWeight: "700", marginTop: 6 },
  hint: { color: colors.textTertiary, fontSize: 13, marginTop: 4 },
  card: { marginHorizontal: space.lg, marginBottom: space.md, padding: space.lg, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg },
  actRow: { flexDirection: "row", gap: 8, marginTop: space.lg },
  actBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingVertical: 12, borderWidth: 1, borderRadius: radius.md },
  actText: { fontSize: 13, fontWeight: "700" },
  devCard: { marginHorizontal: space.lg, marginBottom: space.md, padding: space.lg, backgroundColor: colors.surface, borderColor: "rgba(245,158,11,0.3)", borderWidth: 1, borderRadius: radius.lg, flexDirection: "row", alignItems: "center", gap: 12 },
  devIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(245,158,11,0.12)", alignItems: "center", justifyContent: "center" },
  devValue: { color: colors.warning, fontFamily: "monospace", fontSize: 18, fontWeight: "700", marginTop: 2 },
  movRow: { flexDirection: "row", marginTop: space.md, gap: 6 },
  movLabel: { color: colors.textTertiary, fontSize: 11, letterSpacing: 0.8, textTransform: "uppercase" },
  movValue: { fontFamily: "monospace", fontSize: 14, fontWeight: "700", marginTop: 4 },
  modalBg: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.6)" },
  sheet: { backgroundColor: colors.surface, borderTopColor: colors.border, borderTopWidth: 1, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: space.xl, paddingBottom: space.xxl },
  drag: { width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, alignSelf: "center", marginBottom: space.lg },
  sheetTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: "700", marginBottom: space.lg },
  fieldLabel: { color: colors.textSecondary, fontSize: 12, marginBottom: 6, marginTop: 10 },
  input: { backgroundColor: colors.inputBg, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 12, paddingLeft: 36, color: colors.textPrimary, fontSize: 16, fontFamily: "monospace" },
  prefix: { position: "absolute", left: 12, color: colors.textTertiary, fontSize: 14, fontWeight: "600", zIndex: 1 },
  saveBtn: { marginTop: space.lg, backgroundColor: colors.primary, paddingVertical: 14, borderRadius: radius.md, alignItems: "center" },
  saveBtnText: { color: "#0a0a0a", fontWeight: "700", fontSize: 15 },
});
