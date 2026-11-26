import { Modal, View, Text, TouchableOpacity, StyleSheet, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, space } from "@/src/lib/theme";

// Pergunta o que cobrar antes de abrir o WhatsApp
export default function CobrarModal({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (comCapital: boolean) => void;
}) {
  const insets = useSafeAreaInsets();
  const pick = (c: boolean) => {
    onClose();
    onPick(c);
  };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={[s.sheet, { paddingBottom: space.xl + insets.bottom }]} onPress={() => {}}>
          <Text style={s.title}>O que cobrar?</Text>
          <TouchableOpacity style={s.opt} onPress={() => pick(false)} testID="cobrar-juros">
            <Ionicons name="trending-up" size={22} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={s.optTitle}>Só os juros</Text>
              <Text style={s.optSub}>O cliente paga os juros e renova</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity style={s.opt} onPress={() => pick(true)} testID="cobrar-juros-capital">
            <Ionicons name="cash" size={22} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={s.optTitle}>Juros + capital</Text>
              <Text style={s.optSub}>Cobra o valor total para quitar</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity style={s.cancel} onPress={onClose} testID="cobrar-cancelar">
            <Text style={s.cancelText}>Cancelar</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg, paddingBottom: space.xl, gap: space.sm },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: "800", marginBottom: space.sm },
  opt: { flexDirection: "row", alignItems: "center", gap: 12, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: space.md, minHeight: 56 },
  optTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  optSub: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },
  cancel: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  cancelText: { color: colors.textSecondary, fontSize: 15, fontWeight: "600" },
});
