import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { api } from "@/src/lib/api";
import { formatBRL } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";
import { storage } from "@/src/utils/storage";
import { exportBackup, importBackup } from "@/src/lib/backup";

const HIDE_VALUES_KEY = "painel_hide_values_v1";

export default function Dashboard() {
  const router = useRouter();
  const [stats, setStats] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hideValues, setHideValues] = useState(false);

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

  const fmt = (v: number | null | undefined) =>
    hideValues ? "R$ ••••••" : formatBRL(v ?? 0);

  const load = useCallback(async () => {
    try {
      const s = await api.dashboard();
      setStats(s);
    } catch (e) {
      console.warn(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onRefresh = () => {
    setRefreshing(true);
    load();
  };

  const handleBackup = () => {
    Alert.alert("Backup", "O que deseja fazer?", [
      {
        text: "📤 Exportar dados",
        onPress: async () => {
          try {
            await exportBackup();
          } catch (e: any) {
            Alert.alert("Erro", e.message || "Falha ao exportar");
          }
        },
      },
      {
        text: "📥 Importar dados",
        onPress: async () => {
          Alert.alert(
            "Atenção",
            "Importar vai SUBSTITUIR todos os dados atuais pelo conteúdo do arquivo. Continuar?",
            [
              { text: "Cancelar", style: "cancel" },
              {
                text: "Substituir",
                style: "destructive",
                onPress: async () => {
                  try {
                    const r = await importBackup();
                    if (r) {
                      Alert.alert(
                        "Pronto!",
                        `Importado: ${r.clients} clientes, ${r.operations} operações.`,
                      );
                      load();
                    }
                  } catch (e: any) {
                    Alert.alert("Erro", e.message || "Falha ao importar");
                  }
                },
              },
            ],
          );
        },
      },
      { text: "Cancelar", style: "cancel" },
    ]);
  };

  return (
    <SafeAreaView style={s.safe}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
      >
        {/* Header */}
        <View style={s.header}>
          <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" }}>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrow}>JURO.SA</Text>
              <Text style={s.h1}>Painel</Text>
              <Text style={s.subtitle}>Troca de cheques · offline</Text>
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TouchableOpacity onPress={toggleHide} style={s.iconBtn} testID="btn-toggle-hide">
                <Ionicons
                  name={hideValues ? "eye-off-outline" : "eye-outline"}
                  size={20}
                  color={hideValues ? colors.warning : colors.textSecondary}
                />
              </TouchableOpacity>
              <TouchableOpacity onPress={handleBackup} style={s.iconBtn} testID="btn-backup">
                <Ionicons name="cloud-upload-outline" size={20} color={colors.primary} />
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
        ) : (
          <>
            {/* BIG — Capital na rua */}
            <View style={[s.bigCard, { borderColor: colors.primarySoft }]}>
              <Text style={s.eyebrowSmall}>CAPITAL NA RUA</Text>
              <Text style={[s.bigValue, { color: colors.primary }]}>
                {fmt(stats?.cheques_aberto_face)}
              </Text>
              <Text style={s.hint}>{stats?.cheques_aberto_qtd || 0} cheques em aberto</Text>
            </View>

            {/* Row: Operado + Juros */}
            <View style={s.row}>
              <View style={[s.cardSm, { marginRight: 6 }]}>
                <Text style={s.eyebrowSmall}>OPERADO TOTAL</Text>
                <Text style={s.midValue}>{fmt(stats?.cheques_operado)}</Text>
                <Text style={s.hint}>{stats?.cheques_qtd || 0} cheques · todos</Text>
              </View>
              <View style={[s.cardSm, { marginLeft: 6 }]}>
                <Text style={s.eyebrowSmall}>JUROS TOTAL</Text>
                <Text style={[s.midValue, { color: colors.primary }]}>
                  {fmt(stats?.cheques_juros)}
                </Text>
                <Text style={s.hint}>Líquido: {fmt(stats?.cheques_liquido)}</Text>
              </View>
            </View>

            {/* Row: Recebidos + A Receber */}
            <View style={s.row}>
              <View style={[s.cardSm, { marginRight: 6 }]}>
                <Text style={s.eyebrowSmall}>RECEBIDOS</Text>
                <Text style={[s.midValue, { color: colors.success }]}>
                  {fmt(stats?.cheques_recebidos_face)}
                </Text>
                <Text style={s.hint}>{stats?.cheques_recebidos_qtd || 0} cheques</Text>
              </View>
              <View style={[s.cardSm, { marginLeft: 6 }]}>
                <Text style={s.eyebrowSmall}>JUROS A RECEBER</Text>
                <Text style={[s.midValue, { color: colors.warning }]}>
                  {fmt(stats?.juros_a_receber)}
                </Text>
                <Text style={s.hint}>em cheques em aberto</Text>
              </View>
            </View>

            {/* Mês atual */}
            <View style={s.card}>
              <Text style={s.eyebrowSmall}>ESTE MÊS</Text>
              <View style={s.monthRow}>
                <View style={s.monthCell}>
                  <Text style={s.monthLabel}>Operações</Text>
                  <Text style={s.monthValue}>{stats?.mes_operacoes || 0}</Text>
                </View>
                <View style={s.monthCell}>
                  <Text style={s.monthLabel}>Volume</Text>
                  <Text style={s.monthValue}>{fmt(stats?.mes_volume)}</Text>
                </View>
                <View style={s.monthCell}>
                  <Text style={s.monthLabel}>Juros</Text>
                  <Text style={[s.monthValue, { color: colors.primary }]}>
                    {fmt(stats?.mes_juros)}
                  </Text>
                </View>
              </View>
            </View>

            {/* Actions */}
            <View style={s.row}>
              <TouchableOpacity
                style={[s.actionBtn, { marginRight: 6, backgroundColor: colors.primary }]}
                onPress={() => router.push("/(tabs)/nova")}
                testID="dash-nova"
              >
                <Ionicons name="add-circle" size={18} color="#0a0a0a" />
                <Text style={[s.actionText, { color: "#0a0a0a" }]}>Nova operação</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  s.actionBtn,
                  { marginLeft: 6, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
                ]}
                onPress={() => router.push("/(tabs)/historico")}
                testID="dash-historico"
              >
                <Ionicons name="time-outline" size={18} color={colors.textPrimary} />
                <Text style={[s.actionText, { color: colors.textPrimary }]}>Histórico</Text>
              </TouchableOpacity>
            </View>

            <Text style={s.clientsLine}>
              <Ionicons name="people-outline" size={12} color={colors.textTertiary} />{" "}
              {stats?.total_clientes || 0} clientes cadastrados
            </Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { padding: space.lg, paddingBottom: space.sm },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  eyebrow: { color: colors.primary, fontSize: 11, letterSpacing: 2, fontWeight: "700" },
  eyebrowSmall: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1.5, fontWeight: "700" },
  h1: { color: colors.textPrimary, fontSize: 26, fontWeight: "700", letterSpacing: -0.5, marginTop: 4 },
  subtitle: { color: colors.textTertiary, fontSize: 12, marginTop: 2 },
  bigCard: {
    marginHorizontal: space.lg,
    marginBottom: space.md,
    padding: space.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderRadius: radius.xl,
  },
  bigValue: { fontFamily: "monospace", fontSize: 28, fontWeight: "700", marginTop: 6 },
  midValue: {
    color: colors.textPrimary,
    fontFamily: "monospace",
    fontSize: 18,
    fontWeight: "700",
    marginTop: 6,
  },
  hint: { color: colors.textTertiary, fontSize: 11, marginTop: 4 },
  row: { flexDirection: "row", marginHorizontal: space.lg, marginBottom: space.md },
  cardSm: {
    flex: 1,
    padding: space.lg,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
  },
  card: {
    marginHorizontal: space.lg,
    marginBottom: space.md,
    padding: space.lg,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
  },
  monthRow: { flexDirection: "row", marginTop: space.md },
  monthCell: { flex: 1 },
  monthLabel: { color: colors.textTertiary, fontSize: 10, letterSpacing: 0.8, textTransform: "uppercase" },
  monthValue: {
    color: colors.textPrimary,
    fontFamily: "monospace",
    fontSize: 14,
    fontWeight: "700",
    marginTop: 4,
  },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 14,
    borderRadius: radius.md,
  },
  actionText: { fontSize: 14, fontWeight: "700" },
  clientsLine: {
    color: colors.textTertiary,
    fontSize: 12,
    textAlign: "center",
    marginTop: 8,
  },
});
