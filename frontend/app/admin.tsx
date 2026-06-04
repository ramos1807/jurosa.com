import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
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

type Payment = {
  id: string;
  user_id: string;
  user_email: string;
  user_name: string;
  valor: number;
  status: string;
  pix_brcode: string;
  txid: string;
  created_at: string;
  confirmed_at?: string | null;
  expires_at?: string | null;
};

type AdminUser = {
  user_id: string;
  email: string;
  name: string;
  provider: string;
  plan_status: string;
  trial_ends_at?: string | null;
  plan_renews_at?: string | null;
  created_at?: string;
};

export default function AdminScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [tab, setTab] = useState<"pagamentos" | "usuarios">("pagamentos");
  const [pagamentos, setPagamentos] = useState<Payment[]>([]);
  const [usuarios, setUsuarios] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [pR, uR] = await Promise.all([
        fetch(`${BASE}/api/billing/admin/pagamentos`, { headers: authH() }),
        fetch(`${BASE}/api/billing/admin/usuarios`, { headers: authH() }),
      ]);
      if (pR.ok) setPagamentos(await pR.json());
      if (uR.ok) setUsuarios(await uR.json());
    } catch (e) {
      console.warn(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (user && !user.is_admin) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.topBar}>
          <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
            <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.topTitle}>Admin</Text>
          <View style={{ width: 40 }} />
        </View>
        <View style={{ padding: 24, alignItems: "center", marginTop: 40 }}>
          <Ionicons name="lock-closed" size={48} color={colors.danger} />
          <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: "700", marginTop: 10 }}>
            Acesso restrito
          </Text>
          <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 4, textAlign: "center" }}>
            Apenas o dono do aplicativo tem acesso a este painel.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const confirmar = (p: Payment) => {
    Alert.alert(
      "Confirmar pagamento?",
      `${p.user_name} (${p.user_email})\nValor: ${formatBRL(p.valor)}\n\nIsso libera 30 dias de plano ativo.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Confirmar",
          onPress: async () => {
            try {
              const r = await fetch(`${BASE}/api/billing/admin/confirmar/${p.id}`, { method: "POST", headers: authH() });
              if (!r.ok) throw new Error(await r.text());
              await load();
            } catch (e: any) {
              Alert.alert("Erro", e?.message ?? "Falha");
            }
          },
        },
      ],
    );
  };

  const cancelar = (p: Payment) => {
    Alert.alert("Cancelar pagamento?", "O cliente precisará gerar outro Pix.", [
      { text: "Voltar", style: "cancel" },
      {
        text: "Cancelar pagamento",
        style: "destructive",
        onPress: async () => {
          await fetch(`${BASE}/api/billing/admin/cancelar/${p.id}`, { method: "POST", headers: authH() });
          await load();
        },
      },
    ]);
  };

  const pendentes = pagamentos.filter((p) => p.status === "pendente");
  const confirmados = pagamentos.filter((p) => p.status === "confirmado");
  const totalRecebido = confirmados.reduce((s, p) => s + p.valor, 0);

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>Painel Admin</Text>
        <View style={{ width: 40 }} />
      </View>

      {/* Resumo */}
      <View style={styles.summary}>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>USUÁRIOS</Text>
          <Text style={styles.summaryValue}>{usuarios.length}</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>PENDENTES</Text>
          <Text style={[styles.summaryValue, { color: colors.warning }]}>{pendentes.length}</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>RECEBIDO</Text>
          <Text style={[styles.summaryValue, { color: colors.primary, fontSize: 14 }]}>
            {formatBRL(totalRecebido)}
          </Text>
        </View>
      </View>

      <View style={styles.tabs}>
        <TouchableOpacity
          style={[styles.tab, tab === "pagamentos" && styles.tabActive]}
          onPress={() => setTab("pagamentos")}
        >
          <Text style={[styles.tabText, tab === "pagamentos" && styles.tabTextActive]}>
            Pagamentos
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, tab === "usuarios" && styles.tabActive]}
          onPress={() => setTab("usuarios")}
        >
          <Text style={[styles.tabText, tab === "usuarios" && styles.tabTextActive]}>
            Usuários
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={colors.primary} />}
        >
          {tab === "pagamentos" ? (
            pagamentos.length === 0 ? (
              <Text style={styles.empty}>Nenhum pagamento ainda.</Text>
            ) : (
              pagamentos.map((p) => (
                <View key={p.id} style={[styles.card, p.status === "confirmado" && { opacity: 0.7 }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>{p.user_name}</Text>
                    <Text style={styles.cardMeta}>{p.user_email}</Text>
                    <Text style={styles.cardMeta}>
                      {new Date(p.created_at).toLocaleString("pt-BR")} · TX {p.txid.slice(0, 8)}
                    </Text>
                    {p.confirmed_at && (
                      <Text style={[styles.cardMeta, { color: colors.primary }]}>
                        Confirmado em {new Date(p.confirmed_at).toLocaleDateString("pt-BR")}
                      </Text>
                    )}
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={styles.cardValor}>{formatBRL(p.valor)}</Text>
                    <View
                      style={[
                        styles.badge,
                        p.status === "confirmado" && { backgroundColor: "rgba(16,185,129,0.15)" },
                        p.status === "cancelado" && { backgroundColor: "rgba(239,68,68,0.15)" },
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          {
                            color:
                              p.status === "confirmado"
                                ? colors.primary
                                : p.status === "cancelado"
                                ? colors.danger
                                : colors.warning,
                          },
                        ]}
                      >
                        {p.status.toUpperCase()}
                      </Text>
                    </View>
                    {p.status === "pendente" && (
                      <View style={{ flexDirection: "row", gap: 6, marginTop: 8 }}>
                        <TouchableOpacity style={styles.confirmBtn} onPress={() => confirmar(p)}>
                          <Ionicons name="checkmark-circle" size={14} color="#0a0a0a" />
                          <Text style={styles.confirmText}>Confirmar</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.cancelBtn} onPress={() => cancelar(p)}>
                          <Ionicons name="close" size={14} color={colors.danger} />
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                </View>
              ))
            )
          ) : usuarios.length === 0 ? (
            <Text style={styles.empty}>Nenhum usuário ainda.</Text>
          ) : (
            usuarios.map((u) => (
              <View key={u.user_id} style={styles.card}>
                <View style={[styles.avatar, u.plan_status === "owner" && { backgroundColor: "rgba(245,158,11,0.2)" }]}>
                  <Text style={styles.avatarText}>
                    {(u.name || u.email || "?").charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>
                    {u.name}
                    {u.plan_status === "owner" && (
                      <Text style={{ color: colors.warning }}> · DONO</Text>
                    )}
                  </Text>
                  <Text style={styles.cardMeta}>{u.email}</Text>
                  <Text style={styles.cardMeta}>
                    Provedor: {u.provider} · Status:{" "}
                    <Text style={{ color: u.plan_status === "active" ? colors.primary : u.plan_status === "expired" ? colors.danger : colors.warning, fontWeight: "700" }}>
                      {u.plan_status}
                    </Text>
                  </Text>
                  {u.plan_renews_at && (
                    <Text style={styles.cardMeta}>
                      Renova em: {new Date(u.plan_renews_at).toLocaleDateString("pt-BR")}
                    </Text>
                  )}
                  {!u.plan_renews_at && u.trial_ends_at && (
                    <Text style={styles.cardMeta}>
                      Trial até: {new Date(u.trial_ends_at).toLocaleDateString("pt-BR")}
                    </Text>
                  )}
                </View>
              </View>
            ))
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: space.md, paddingVertical: space.sm },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  topTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: "700" },
  summary: { flexDirection: "row", gap: 8, paddingHorizontal: space.lg, marginBottom: space.md },
  summaryCard: { flex: 1, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: space.sm, alignItems: "center" },
  summaryLabel: { color: colors.textTertiary, fontSize: 9, letterSpacing: 1, fontWeight: "700" },
  summaryValue: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 18, fontWeight: "700", marginTop: 4 },
  tabs: { flexDirection: "row", paddingHorizontal: space.lg, gap: 8, marginBottom: space.sm },
  tab: { flex: 1, paddingVertical: 10, borderRadius: radius.md, alignItems: "center", backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
  tabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { color: colors.textSecondary, fontSize: 13, fontWeight: "600" },
  tabTextActive: { color: "#0a0a0a", fontWeight: "700" },
  card: { flexDirection: "row", backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.md, gap: 10, marginBottom: space.sm },
  cardTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: "700" },
  cardMeta: { color: colors.textTertiary, fontSize: 11, marginTop: 2 },
  cardValor: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 14, fontWeight: "700" },
  badge: { marginTop: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: "rgba(245,158,11,0.15)" },
  badgeText: { fontSize: 9, fontWeight: "700", letterSpacing: 0.5 },
  confirmBtn: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: colors.primary, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill },
  confirmText: { color: "#0a0a0a", fontWeight: "700", fontSize: 11 },
  cancelBtn: { width: 26, height: 26, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, borderColor: colors.danger, borderWidth: 1 },
  empty: { color: colors.textTertiary, textAlign: "center", marginTop: 40, fontSize: 13 },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(16,185,129,0.12)", alignItems: "center", justifyContent: "center" },
  avatarText: { color: colors.primary, fontSize: 14, fontWeight: "700" },
});
