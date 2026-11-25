import { useCallback, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/src/lib/api";
import { formatBRL, isoToBrDate } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

// Lista de cheques em aberto com vencimento e valor de HOJE (com juros e atraso)
export default function ChequesAbertos() {
  const router = useRouter();
  const [items, setItems] = useState<any[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      api
        .dividas()
        .then((d: any) => setItems((d?.items || []).filter((i: any) => i.type === "cheque")))
        .catch(() => setItems([]));
    }, []),
  );

  if (!items) return null;
  const total = items.reduce((a, i) => a + (i.valor_hoje ?? i.valor ?? 0), 0);

  return (
    <View style={{ gap: space.sm, marginTop: space.md }}>
      <View style={s.head}>
        <Text style={s.headTitle}>Cheques em aberto · {items.length}</Text>
        <Text style={s.headTotal} testID="cheques-abertos-total">{formatBRL(total)}</Text>
      </View>
      {items.length === 0 && <Text style={s.empty}>Nenhum cheque em aberto</Text>}
      {items.map((it) => {
        const cor = it.vencido ? colors.danger : it.dias_para_vencer <= 3 ? colors.warning : colors.primary;
        const status = it.vencido
          ? `VENCIDO ${-it.dias_para_vencer}d`
          : it.dias_para_vencer === 0
          ? "HOJE"
          : `${it.dias_para_vencer}d`;
        return (
          <TouchableOpacity
            key={`${it.op_id}-${it.idx}`}
            style={[s.card, { borderColor: cor + "55" }]}
            onPress={() => router.push(`/operacao/${it.op_id}` as any)}
            testID={`cheque-aberto-${it.op_id}-${it.idx}`}
          >
            <View style={s.row}>
              <Text style={s.client} numberOfLines={1}>{it.client_name}</Text>
              <Text style={[s.status, { color: cor, borderColor: cor + "66" }]}>{status}</Text>
            </View>
            <Text style={s.meta}>Venc {isoToBrDate(it.vencimento)} · {it.label}</Text>
            <View style={s.row}>
              <View style={{ flex: 1 }}>
                <Text style={s.lbl}>Valor hoje</Text>
                <Text style={s.val}>{formatBRL(it.valor_hoje ?? it.valor)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.lbl}>Juros hoje</Text>
                <Text style={[s.val, { color: colors.primary }]}>{formatBRL(it.juros_hoje ?? it.juros)}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  headTitle: { color: colors.textSecondary, fontSize: 12, fontWeight: "700", letterSpacing: 1, textTransform: "uppercase" },
  headTotal: { color: colors.primary, fontFamily: "monospace", fontSize: 14, fontWeight: "700" },
  empty: { color: colors.textTertiary, fontSize: 13 },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderRadius: radius.lg, padding: space.md, gap: 6 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  client: { color: colors.textPrimary, fontSize: 15, fontWeight: "700", flex: 1 },
  status: { fontSize: 11, fontWeight: "700", borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 2 },
  meta: { color: colors.textTertiary, fontSize: 12 },
  lbl: { color: colors.textTertiary, fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
  val: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 13, fontWeight: "700", marginTop: 2 },
});
