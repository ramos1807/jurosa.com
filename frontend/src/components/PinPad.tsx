import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/src/lib/theme";

export const PIN_LEN = 4;

type Props = {
  value: string;
  onChange: (v: string) => void;
  error?: boolean;
  onBio?: () => void; // mostra botão de digital no canto esquerdo
};

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "bio", "0", "del"];

export function PinPad({ value, onChange, error, onBio }: Props) {
  const press = (k: string) => {
    if (k === "del") return onChange(value.slice(0, -1));
    if (k === "bio") return onBio?.();
    if (value.length < PIN_LEN) onChange(value + k);
  };

  return (
    <View style={s.wrap}>
      <View style={s.dots} testID="pin-dots">
        {Array.from({ length: PIN_LEN }).map((_, i) => (
          <View
            key={i}
            style={[
              s.dot,
              i < value.length && s.dotOn,
              error && s.dotErr,
            ]}
          />
        ))}
      </View>
      <View style={s.grid}>
        {KEYS.map((k) => {
          if (k === "bio" && !onBio) return <View key={k} style={s.key} />;
          return (
            <TouchableOpacity
              key={k}
              style={[s.key, k !== "bio" && k !== "del" && s.keyNum]}
              onPress={() => press(k)}
              testID={`pin-key-${k}`}
              activeOpacity={0.6}
            >
              {k === "del" ? (
                <Ionicons name="backspace-outline" size={26} color={colors.textSecondary} />
              ) : k === "bio" ? (
                <Ionicons name="finger-print" size={30} color={colors.primary} />
              ) : (
                <Text style={s.keyText}>{k}</Text>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: "center", width: "100%" },
  dots: { flexDirection: "row", gap: 18, marginBottom: 36 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.textTertiary },
  dotOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  dotErr: { borderColor: colors.danger, backgroundColor: colors.danger },
  grid: { flexDirection: "row", flexWrap: "wrap", width: 288, justifyContent: "space-between", rowGap: 16 },
  key: { width: 80, height: 80, borderRadius: 40, alignItems: "center", justifyContent: "center" },
  keyNum: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  keyText: { color: colors.textPrimary, fontSize: 30, fontWeight: "600" },
});
