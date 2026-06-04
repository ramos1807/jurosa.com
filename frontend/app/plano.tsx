import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Platform,
  Share,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { getAuthToken } from "@/src/lib/api";
import { useAuth } from "@/src/lib/auth";
import { formatBRL } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;
const authH = (): Record<string, string> => {
  const t = getAuthToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
};

type Plan = {
  plan_status: "trial" | "active" | "expired";
  days_left: number;
  is_active: boolean;
  preco: number;
  pix_chave: string;
  pix_nome: string;
  trial_ends_at?: string | null;
  plan_renews_at?: string | null;
};

type Payment = {
  id: string;
  valor: number;
  status: string;
  pix_brcode: string;
  pix_chave: string;
  pix_nome: string;
  txid: string;
  created_at: string;
  confirmed_at?: string | null;
  expires_at?: string | null;
};

async function copyToClipboard(text: string) {
  try {
    if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
    } else {
      const Clipboard = await import("expo-clipboard");
      await Clipboard.setStringAsync(text);
    }
  } catch {}
}

export default function PlanoScreen() {
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [planR, paysR] = await Promise.all([
        fetch(`${BASE}/api/billing/plan`, { headers: authH() }),
        fetch(`${BASE}/api/billing/meus-pagamentos`, { headers: authH() }),
      ]);
      const planJ = (await planR.json()) as Plan;
      const paysJ = (await paysR.json()) as Payment[];
      setPlan(planJ);
      const pendente = paysJ.find((p) => p.status === "pendente");
      setPayment(pendente || null);
      await refreshUser();
    } catch (e) {
      console.warn(e);
    } finally {
      setLoading(false);
    }
  }, [refreshUser]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onCriarPix = async () => {
    setCreating(true);
    try {
      const r = await fetch(`${BASE}/api/billing/criar-pix`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authH() },
      });
      if (!r.ok) throw new Error(await r.text());
      const p = (await r.json()) as Payment;
      setPayment(p);
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha ao gerar Pix.");
    } finally {
      setCreating(false);
    }
  };

  const copiarBrcode = async () => {
    if (!payment) return;
    await copyToClipboard(payment.pix_brcode);
    Alert.alert("Copiado!", "Cole esse código no app do seu banco para pagar.");
  };

  const compartilhar = async () => {
    if (!payment) return;
    const txt = `*Pagamento CredFácil*\n\nValor: ${formatBRL(payment.valor)}\n\nPix Copia-e-Cola:\n${payment.pix_brcode}\n\nBeneficiário: ${payment.pix_nome}\nChave: ${payment.pix_chave}`;
    try { await Share.share({ message: txt }); } catch {}
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator color={colors.primary} style={{ marginTop: 60 }} />
      </SafeAreaView>
    );
  }

  const isTrial = plan?.plan_status === "trial";
  const isActive = plan?.plan_status === "active";
  const isExpired = plan?.plan_status === "expired";

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>Meu Plano</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}>
        {/* Status */}
        <View
          style={[
            styles.statusCard,
            {
              borderColor: isExpired
                ? "rgba(239,68,68,0.4)"
                : isActive
                ? "rgba(16,185,129,0.4)"
                : "rgba(245,158,11,0.4)",
            },
          ]}
        >
          <Ionicons
            name={isExpired ? "warning" : isActive ? "checkmark-circle" : "gift"}
            size={36}
            color={isExpired ? colors.danger : isActive ? colors.primary : colors.warning}
          />
          <Text style={styles.statusTitle}>
            {isTrial ? "Período de Teste Grátis" : isActive ? "Plano Ativo" : "Plano Expirado"}
          </Text>
          <Text style={styles.statusSub}>
            {isExpired
              ? "Renove agora para continuar criando novos registros."
              : `Restam ${plan?.days_left ?? 0} dia(s)`}
          </Text>
          <Text style={styles.statusMeta}>
            {isActive && plan?.plan_renews_at
              ? `Renova em ${new Date(plan.plan_renews_at).toLocaleDateString("pt-BR")}`
              : isTrial && plan?.trial_ends_at
              ? `Trial termina em ${new Date(plan.trial_ends_at).toLocaleDateString("pt-BR")}`
              : ""}
          </Text>
        </View>

        {/* Preço */}
        <View style={styles.precoCard}>
          <View style={{ flex: 1 }}>
            <Text style={styles.precoLabel}>MENSALIDADE</Text>
            <Text style={styles.precoValue}>{formatBRL(plan?.preco ?? 49.99)}</Text>
            <Text style={styles.precoSub}>renovação por 30 dias</Text>
          </View>
          <Ionicons name="card-outline" size={32} color={colors.primary} />
        </View>

        {/* Pix Pending */}
        {payment ? (
          <View style={styles.pixCard}>
            <Text style={styles.pixTitle}>Pagamento Pix Pendente</Text>
            <Text style={styles.pixSub}>
              Pague {formatBRL(payment.valor)} para {payment.pix_nome}
            </Text>

            <View style={styles.brcodeBox}>
              <Text style={styles.brcodeLabel}>PIX COPIA-E-COLA</Text>
              <Text style={styles.brcodeText} numberOfLines={4}>
                {payment.pix_brcode}
              </Text>
            </View>

            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity style={styles.copyBtn} onPress={copiarBrcode}>
                <Ionicons name="copy-outline" size={16} color="#0a0a0a" />
                <Text style={styles.copyBtnText}>Copiar código</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.shareBtn} onPress={compartilhar}>
                <Ionicons name="share-outline" size={16} color={colors.textPrimary} />
                <Text style={styles.shareBtnText}>Compartilhar</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.howBox}>
              <Text style={styles.howTitle}>Como pagar:</Text>
              <Text style={styles.howStep}>1️⃣ Copie o código acima</Text>
              <Text style={styles.howStep}>2️⃣ Abra o app do seu banco</Text>
              <Text style={styles.howStep}>3️⃣ Pix → Pix Copia-e-Cola</Text>
              <Text style={styles.howStep}>4️⃣ Cole o código e confirme</Text>
              <Text style={[styles.howStep, { color: colors.warning, marginTop: 6 }]}>
                ⚠️ Após pagar, envie o comprovante. Você será ativado em até 1 dia útil.
              </Text>
            </View>
          </View>
        ) : (
          <TouchableOpacity
            style={[styles.gerarBtn, creating && { opacity: 0.6 }]}
            onPress={onCriarPix}
            disabled={creating}
          >
            {creating ? (
              <ActivityIndicator color="#0a0a0a" />
            ) : (
              <>
                <Ionicons name="qr-code-outline" size={20} color="#0a0a0a" />
                <Text style={styles.gerarBtnText}>
                  {isExpired || isTrial ? "Gerar Pix para renovar" : "Renovar antecipado"}
                </Text>
              </>
            )}
          </TouchableOpacity>
        )}

        <TouchableOpacity style={styles.refreshBtn} onPress={load}>
          <Ionicons name="refresh" size={16} color={colors.textSecondary} />
          <Text style={styles.refreshText}>Atualizar status</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: space.md, paddingVertical: space.sm },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  topTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: "700" },
  statusCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    alignItems: "center",
    marginBottom: space.md,
  },
  statusTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: "700", marginTop: 10 },
  statusSub: { color: colors.textSecondary, fontSize: 14, marginTop: 4, textAlign: "center" },
  statusMeta: { color: colors.textTertiary, fontSize: 12, marginTop: 6, textAlign: "center" },
  precoCard: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    alignItems: "center",
    marginBottom: space.md,
  },
  precoLabel: { color: colors.textTertiary, fontSize: 11, fontWeight: "700", letterSpacing: 1 },
  precoValue: { color: colors.primary, fontFamily: "monospace", fontSize: 24, fontWeight: "800", marginTop: 4 },
  precoSub: { color: colors.textTertiary, fontSize: 11, marginTop: 2 },
  pixCard: {
    backgroundColor: colors.surface,
    borderColor: "rgba(16,185,129,0.3)",
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  pixTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  pixSub: { color: colors.textSecondary, fontSize: 13, marginTop: 4, marginBottom: space.md },
  brcodeBox: {
    backgroundColor: colors.bg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: space.md,
    marginBottom: space.md,
  },
  brcodeLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, fontWeight: "700", marginBottom: 6 },
  brcodeText: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 11 },
  copyBtn: {
    flex: 1,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: radius.md,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
  },
  copyBtnText: { color: "#0a0a0a", fontWeight: "700", fontSize: 13 },
  shareBtn: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  shareBtnText: { color: colors.textPrimary, fontWeight: "600", fontSize: 13 },
  howBox: {
    marginTop: space.md,
    padding: space.md,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
  },
  howTitle: { color: colors.textSecondary, fontSize: 12, fontWeight: "700", marginBottom: 6 },
  howStep: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  gerarBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 16,
    borderRadius: radius.md,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
  },
  gerarBtnText: { color: "#0a0a0a", fontWeight: "700", fontSize: 15 },
  refreshBtn: {
    marginTop: space.lg,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    padding: 12,
  },
  refreshText: { color: colors.textSecondary, fontSize: 13, fontWeight: "600" },
});
