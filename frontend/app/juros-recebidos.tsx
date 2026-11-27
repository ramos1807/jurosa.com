import { useCallback, useMemo, useState } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/src/lib/api";
import { colors, radius, space } from "@/src/lib/theme";
import { formatBRL, isoToBrDate } from "@/src/lib/format";

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const nomeMes = (ym: string) => {
  const [y, m] = ym.split("-");
  return `${MESES[parseInt(m, 10) - 1]} / ${y}`;
};
const mesAtual = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const shiftMes = (ym: string, k: number) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + k, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

type Item = { data: string; nome: string; detalhe: string; valor: number };

// Extrato de JUROS RECEBIDOS por mês: data, cliente, origem e valor
export default function JurosRecebidos() {
  const router = useRouter();
  const [meses, setMeses] = useState<Record<string, Item[]> | null>(null);
  const [mes, setMes] = useState(mesAtual());

  useFocusEffect(
    useCallback(() => {
      api
        .resumoMensal()
        .then((d: any) => {
          const m: Record<string, Item[]> = {};
          for (const r of d?.meses || []) m[r.mes] = r.itens_juros || [];
          setMeses(m);
        })
        .catch(() => setMeses({}));
    }, []),
  );

  const itens = useMemo(() => [...(meses?.[mes] || [])].sort((a, b) => b.data.localeCompare(a.data)), [meses, mes]);
  const total = itens.reduce((a, i) => a + i.valor, 0);
  // Resumo por cliente no mês
  const porCliente = useMemo(() => {
    const acc = new Map<string, number>();
    for (const i of itens) acc.set(i.nome, (acc.get(i.nome) || 0) + i.valor);
    return Array.from(acc.entries()).sort((a, b) => b[1] - a[1]);
  }, [itens]);

  return (
    <SafeAreaView style={s.container} edges={["top"]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.iconBtn} testID="back-btn">
          <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={s.title}>Extrato de juros recebidos</Text>
      </View>

      <View style={s.mesNav}>
        <TouchableOpacity style={s.iconBtn} onPress={() => setMes(shiftMes(mes, -1))} testID="mes-anterior">
          <Ionicons name="chevron-back" size={22} color={colors.primary} />
        </TouchableOpacity>
        <Text style={s.mesNome} testID="mes-nome">{nomeMes(mes)}</Text>
        <TouchableOpacity style={s.iconBtn} onPress={() => setMes(shiftMes(mes, 1))} testID="mes-proximo">
          <Ionicons name="chevron-forward" size={22} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {!meses ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={itens}
          keyExtractor={(_, i) => String(i)}
          contentContainerStyle={{ padding: space.lg, paddingBottom: 80, gap: space.sm }}
          ListHeaderComponent={
            <View style={{ gap: space.sm, marginBottom: space.sm }}>
              <View style={s.totalBox}>
                <Text style={s.lbl}>Total recebido no mês · {itens.length} lançamento(s)</Text>
                <Text style={s.totalVal} testID="extrato-total">{formatBRL(total)}</Text>
              </View>
              {porCliente.length > 1 && (
                <View style={s.card}>
                  <Text style={s.lbl}>Por cliente</Text>
                  {porCliente.map(([nome, v]) => (
                    <View key={nome} style={s.row}>
                      <Text style={s.nome} numberOfLines={1}>{nome}</Text>
                      <Text style={s.valor}>{formatBRL(v)}</Text>
                    </View>
                  ))}
                </View>
              )}
              {itens.length > 0 && <Text style={s.lbl}>Lançamentos</Text>}
            </View>
          }
          ListEmptyComponent={<Text style={s.empty}>Nenhum juros recebido neste mês</Text>}
          renderItem={({ item }) => (
            <View style={s.card} testID="extrato-item">
              <View style={s.row}>
                <Text style={s.nome} numberOfLines={1}>{item.nome}</Text>
                <Text style={s.valor}>{formatBRL(item.valor)}</Text>
              </View>
              <Text style={s.meta}>{isoToBrDate(item.data)} · {item.detalhe}</Text>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  title: { color: colors.textPrimary, fontSize: 20, fontWeight: "800", flex: 1 },
  mesNav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginHorizontal: space.lg, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
  mesNome: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  totalBox: { backgroundColor: colors.surface, borderColor: colors.primary, borderWidth: 1, borderRadius: radius.lg, padding: space.lg },
  totalVal: { color: colors.primary, fontFamily: "monospace", fontSize: 24, fontWeight: "800", marginTop: 4 },
  lbl: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1, textTransform: "uppercase" },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.md, gap: 6 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm },
  nome: { color: colors.textPrimary, fontSize: 15, fontWeight: "700", flex: 1 },
  valor: { color: colors.primary, fontFamily: "monospace", fontSize: 14, fontWeight: "700" },
  meta: { color: colors.textTertiary, fontSize: 12 },
  empty: { color: colors.textTertiary, textAlign: "center", marginTop: 40 },
});
