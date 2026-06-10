import { useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Linking,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { useSubscription, PRODUCT_ID } from "@/src/hooks/useSubscription";
import { colors, radius, space } from "@/src/lib/theme";

const BENEFITS = [
  { icon: "document-text", label: "Cadastro ilimitado de cheques" },
  { icon: "cash", label: "Empréstimos com cálculo automático" },
  { icon: "people", label: "Clientes ilimitados" },
  { icon: "wallet", label: "Despesas e movimentações" },
  { icon: "logo-whatsapp", label: "Propostas e cobranças via WhatsApp" },
  { icon: "cloud-done", label: "Backup automático na nuvem" },
  { icon: "notifications", label: "Lembretes diários de vencimento" },
];

function fmtDate(iso?: string | null): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("pt-BR");
  } catch {
    return "";
  }
}

export default function PremiumScreen() {
  const router = useRouter();
  const {
    plan,
    loading,
    purchasing,
    restoring,
    priceText,
    iapAvailable,
    subscribe,
    restore,
  } = useSubscription();

  const statusBadge = useMemo(() => {
    if (!plan) return null;
    if (plan.plan_status === "owner") {
      return { label: "VITALÍCIO", color: colors.primary, icon: "ribbon" as const };
    }
    if (plan.plan_status === "active") {
      return { label: "ATIVA", color: colors.primary, icon: "checkmark-circle" as const };
    }
    if (plan.plan_status === "trial") {
      return {
        label: `TRIAL · ${plan.days_left} dia${plan.days_left !== 1 ? "s" : ""}`,
        color: colors.warning,
        icon: "time" as const,
      };
    }
    return { label: "EXPIRADA", color: colors.danger, icon: "alert-circle" as const };
  }, [plan]);

  const isPremium = !!plan && (plan.is_active || plan.plan_status === "owner");

  const renewLabel = useMemo(() => {
    if (!plan) return "";
    if (plan.plan_status === "active" && plan.plan_renews_at) {
      return `Renova em ${fmtDate(plan.plan_renews_at)}`;
    }
    if (plan.plan_status === "trial" && plan.trial_ends_at) {
      return `Teste grátis até ${fmtDate(plan.trial_ends_at)}`;
    }
    if (plan.plan_status === "expired") {
      return "Seu acesso expirou. Assine para continuar usando.";
    }
    return "";
  }, [plan]);

  const handleManage = () => {
    if (Platform.OS === "android") {
      Linking.openURL("https://play.google.com/store/account/subscriptions").catch(() => {});
    } else {
      Alert.alert(
        "Gerenciar assinatura",
        "Abra a Google Play Store > Pagamentos e assinaturas para gerenciar.",
      );
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Verificando sua assinatura...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="back-premium">
          <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Premium</Text>
        <View style={{ width: 32 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Hero */}
        <View style={styles.hero}>
          <View style={styles.crownWrap}>
            <Ionicons name="diamond" size={40} color={colors.primary} />
          </View>
          <Text style={styles.heroTitle}>Juro.SA Premium</Text>
          <Text style={styles.heroSubtitle}>
            Controle profissional de cheques e empréstimos sem limites.
          </Text>

          {statusBadge && (
            <View style={[styles.badge, { borderColor: statusBadge.color, backgroundColor: `${statusBadge.color}22` }]}>
              <Ionicons name={statusBadge.icon} size={14} color={statusBadge.color} />
              <Text style={[styles.badgeText, { color: statusBadge.color }]}>{statusBadge.label}</Text>
            </View>
          )}

          {!!renewLabel && <Text style={styles.renewLabel}>{renewLabel}</Text>}
        </View>

        {/* Card de preço */}
        <View style={styles.priceCard}>
          <Text style={styles.priceLabel}>PLANO MENSAL</Text>
          <View style={styles.priceRow}>
            <Text style={styles.priceCurrency}>R$</Text>
            <Text style={styles.priceValue}>{priceText ? priceText.replace(/^R\$\s*/i, "") : "39,99"}</Text>
            <Text style={styles.pricePer}>/mês</Text>
          </View>
          <View style={styles.trialBadge}>
            <Ionicons name="gift" size={14} color={colors.warning} />
            <Text style={styles.trialText}>7 dias grátis para experimentar</Text>
          </View>
          <Text style={styles.priceHint}>
            Cancele a qualquer momento direto pela Google Play.
          </Text>
        </View>

        {/* Lista de benefícios */}
        <View style={styles.card}>
          <Text style={styles.section}>O QUE VOCÊ TEM ACESSO</Text>
          {BENEFITS.map((b) => (
            <View key={b.label} style={styles.benefitRow}>
              <View style={styles.benefitIcon}>
                <Ionicons name={b.icon as any} size={18} color={colors.primary} />
              </View>
              <Text style={styles.benefitText}>{b.label}</Text>
              <Ionicons name="checkmark" size={18} color={colors.primary} />
            </View>
          ))}
        </View>

        {/* CTAs */}
        {isPremium ? (
          <>
            <View style={styles.activeCard}>
              <Ionicons name="checkmark-circle" size={32} color={colors.primary} />
              <Text style={styles.activeTitle}>Você é Premium!</Text>
              <Text style={styles.activeSubtitle}>
                Aproveite todos os recursos sem limites.
              </Text>
            </View>
            {plan?.plan_status !== "owner" && (
              <TouchableOpacity style={styles.secondaryBtn} onPress={handleManage} testID="btn-manage">
                <Ionicons name="settings-outline" size={18} color={colors.textPrimary} />
                <Text style={styles.secondaryBtnText}>Gerenciar assinatura na Google Play</Text>
              </TouchableOpacity>
            )}
          </>
        ) : (
          <>
            <TouchableOpacity
              style={[styles.primaryBtn, (purchasing || !iapAvailable) && { opacity: 0.6 }]}
              onPress={subscribe}
              disabled={purchasing}
              testID="btn-subscribe"
            >
              {purchasing ? (
                <ActivityIndicator color="#0a0a0a" />
              ) : (
                <>
                  <Ionicons name="rocket" size={18} color="#0a0a0a" />
                  <Text style={styles.primaryBtnText}>
                    {plan?.plan_status === "trial" ? "Assinar agora" : "Iniciar 7 dias grátis"}
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.secondaryBtn, restoring && { opacity: 0.6 }]}
              onPress={restore}
              disabled={restoring}
              testID="btn-restore"
            >
              {restoring ? (
                <ActivityIndicator color={colors.textPrimary} />
              ) : (
                <>
                  <Ionicons name="refresh" size={18} color={colors.textPrimary} />
                  <Text style={styles.secondaryBtnText}>Restaurar assinatura (troquei de celular)</Text>
                </>
              )}
            </TouchableOpacity>
          </>
        )}

        {!iapAvailable && (
          <View style={styles.warnBox}>
            <Ionicons name="information-circle" size={18} color={colors.warning} />
            <Text style={styles.warnText}>
              A compra só funciona no app Android instalado pelo Google Play. No navegador esta tela é só uma prévia.
            </Text>
          </View>
        )}

        {/* Fine print */}
        <Text style={styles.finePrint}>
          ID do produto: {PRODUCT_ID} · Cobrança via Google Play. Renovação automática mensal — você pode cancelar a qualquer momento nas configurações da Google Play.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  loader: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  loadingText: { color: colors.textSecondary, fontSize: 13 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    paddingBottom: space.md,
  },
  backBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  headerTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: "700" },
  scroll: { paddingHorizontal: space.lg, paddingBottom: 60, gap: space.md },
  hero: {
    alignItems: "center",
    paddingVertical: space.lg,
    gap: 10,
  },
  crownWrap: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: "rgba(16,185,129,0.12)",
    borderColor: "rgba(16,185,129,0.4)",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heroTitle: { color: colors.textPrimary, fontSize: 28, fontWeight: "800", letterSpacing: -0.5 },
  heroSubtitle: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: "center",
    maxWidth: 320,
    lineHeight: 20,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 4,
  },
  badgeText: { fontSize: 11, fontWeight: "800", letterSpacing: 1 },
  renewLabel: {
    color: colors.textTertiary,
    fontSize: 12,
    marginTop: 2,
  },
  priceCard: {
    backgroundColor: colors.surface,
    borderColor: "rgba(16,185,129,0.4)",
    borderWidth: 2,
    borderRadius: radius.xl,
    padding: space.lg,
    alignItems: "center",
    gap: 8,
  },
  priceLabel: {
    color: colors.primary,
    fontSize: 11,
    letterSpacing: 1.5,
    fontWeight: "700",
  },
  priceRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 4,
  },
  priceCurrency: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  priceValue: { color: colors.textPrimary, fontSize: 48, fontWeight: "800", letterSpacing: -1 },
  pricePer: { color: colors.textTertiary, fontSize: 14 },
  trialBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(245,158,11,0.12)",
    borderColor: "rgba(245,158,11,0.4)",
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    marginTop: 4,
  },
  trialText: { color: colors.warning, fontSize: 12, fontWeight: "700" },
  priceHint: { color: colors.textTertiary, fontSize: 11, textAlign: "center", marginTop: 4 },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  section: {
    color: colors.textTertiary,
    fontSize: 11,
    letterSpacing: 1.5,
    fontWeight: "700",
    marginBottom: space.md,
  },
  benefitRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  benefitIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(16,185,129,0.10)",
    alignItems: "center",
    justifyContent: "center",
  },
  benefitText: { color: colors.textPrimary, fontSize: 14, flex: 1, fontWeight: "500" },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryBtnText: { color: "#0a0a0a", fontSize: 16, fontWeight: "800", letterSpacing: 0.3 },
  secondaryBtn: {
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  secondaryBtnText: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  activeCard: {
    backgroundColor: "rgba(16,185,129,0.08)",
    borderColor: "rgba(16,185,129,0.4)",
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    alignItems: "center",
    gap: 6,
  },
  activeTitle: { color: colors.primary, fontSize: 18, fontWeight: "800" },
  activeSubtitle: { color: colors.textSecondary, fontSize: 13, textAlign: "center" },
  warnBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: "rgba(245,158,11,0.08)",
    borderColor: "rgba(245,158,11,0.3)",
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 12,
  },
  warnText: { color: colors.warning, fontSize: 12, flex: 1, lineHeight: 18 },
  finePrint: {
    color: colors.textTertiary,
    fontSize: 11,
    textAlign: "center",
    lineHeight: 16,
    marginTop: 6,
    paddingHorizontal: 8,
  },
});
