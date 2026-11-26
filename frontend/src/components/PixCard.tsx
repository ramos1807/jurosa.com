import { useEffect, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, space } from "@/src/lib/theme";
import { pixStore } from "@/src/lib/cobranca";

// Chave PIX e nome da empresa que aparecem nas mensagens de cobrança
export default function PixCard() {
  const [chave, setChave] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    pixStore.get().then((c) => {
      setChave(c.chave);
      setEmpresa(c.empresa);
    });
  }, []);

  const salvar = async () => {
    if (!chave.trim()) return setMsg("Informe a chave PIX");
    await pixStore.set({ chave: chave.trim(), empresa: empresa.trim() });
    setMsg("Salvo! As cobranças já usam esses dados.");
  };

  return (
    <View style={s.card}>
      <View style={s.row}>
        <Ionicons name="qr-code-outline" size={26} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text style={s.title}>PIX nas cobranças</Text>
          <Text style={s.sub}>Aparece no fim das mensagens de atraso</Text>
        </View>
      </View>
      <Text style={s.lbl}>Chave PIX</Text>
      <TextInput
        style={s.input}
        value={chave}
        onChangeText={(t) => { setChave(t); setMsg(""); }}
        placeholder="Ex.: CNPJ: 00.000.000/0001-00"
        placeholderTextColor={colors.textTertiary}
        testID="pix-chave"
      />
      <Text style={s.lbl}>Nome da empresa</Text>
      <TextInput
        style={s.input}
        value={empresa}
        onChangeText={(t) => { setEmpresa(t); setMsg(""); }}
        placeholder="Nome que aparece abaixo da chave"
        placeholderTextColor={colors.textTertiary}
        testID="pix-empresa"
      />
      <TouchableOpacity style={s.btn} onPress={salvar} testID="pix-salvar">
        <Text style={s.btnText}>Salvar PIX</Text>
      </TouchableOpacity>
      {!!msg && <Text style={s.msg} testID="pix-msg">{msg}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.lg, gap: space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: space.sm },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },
  lbl: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1, textTransform: "uppercase" },
  input: { backgroundColor: colors.bg, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, color: colors.textPrimary, fontSize: 15, minHeight: 48, paddingHorizontal: space.md },
  btn: { backgroundColor: colors.primary, borderRadius: radius.pill, minHeight: 48, alignItems: "center", justifyContent: "center", marginTop: space.sm },
  btnText: { color: "#0a0a0a", fontSize: 16, fontWeight: "800" },
  msg: { color: colors.primary, fontSize: 14, textAlign: "center", fontWeight: "600" },
});
