import { useCallback, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Switch } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import PixCard from "@/src/components/PixCard";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, space } from "@/src/lib/theme";
import { pinStore, bioAvailable, bioAuthenticate } from "@/src/lib/pin";
import { PinPad, PIN_LEN } from "@/src/components/PinPad";

// Fluxos: criar PIN (digita 2x), trocar PIN (atual → novo 2x), remover (atual).
type Step = null | "current-change" | "current-remove" | "new" | "confirm";

export default function SegurancaScreen() {
  const router = useRouter();
  const [hasPin, setHasPin] = useState(false);
  const [bioOn, setBioOn] = useState(false);
  const [bioOk, setBioOk] = useState(false);
  const [step, setStep] = useState<Step>(null);
  const [value, setValue] = useState("");
  const [first, setFirst] = useState("");
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const [h, b, a] = await Promise.all([pinStore.hasPin(), pinStore.bioEnabled(), bioAvailable()]);
    setHasPin(h);
    setBioOn(b);
    setBioOk(a);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const start = (st: Step) => {
    setStep(st);
    setValue("");
    setFirst("");
    setError("");
    setMsg("");
  };

  const fail = (m: string) => {
    setError(m);
    setTimeout(() => setValue(""), 400);
  };

  const onChange = async (v: string) => {
    setError("");
    setValue(v);
    if (v.length < PIN_LEN) return;

    if (step === "current-change" || step === "current-remove") {
      if (!(await pinStore.checkPin(v))) return fail("PIN atual incorreto");
      if (step === "current-remove") {
        await pinStore.removePin();
        setStep(null);
        setMsg("PIN removido. O app abre sem pedir senha.");
        load();
        return;
      }
      setStep("new");
      setValue("");
      return;
    }
    if (step === "new") {
      setFirst(v);
      setStep("confirm");
      setValue("");
      return;
    }
    if (step === "confirm") {
      if (v !== first) {
        setStep("new");
        setFirst("");
        return fail("Os PINs não batem. Digite o novo PIN de novo.");
      }
      await pinStore.setPin(v);
      setStep(null);
      setMsg("PIN salvo! O app vai pedir ao abrir e após 5 min fora.");
      load();
    }
  };

  const toggleBio = async (on: boolean) => {
    if (on) {
      const ok = await bioAuthenticate();
      if (!ok) return;
    }
    await pinStore.setBioEnabled(on);
    setBioOn(on);
  };

  const titles: Record<Exclude<Step, null>, string> = {
    "current-change": "Digite o PIN atual",
    "current-remove": "Digite o PIN atual para remover",
    new: "Digite o novo PIN (4 números)",
    confirm: "Confirme o novo PIN",
  };

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.top}>
        <TouchableOpacity
          onPress={() => (step ? setStep(null) : router.back())}
          style={s.iconBtn}
          testID="seg-back"
        >
          <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={s.title}>Segurança e PIX</Text>
        <View style={{ width: 44 }} />
      </View>

      {step ? (
        <View style={s.padArea}>
          <Text style={s.stepTitle}>{titles[step]}</Text>
          <Text style={[s.stepSub, !!error && { color: colors.danger }]}>
            {error || " "}
          </Text>
          <PinPad value={value} onChange={onChange} error={!!error} />
        </View>
      ) : (
        <KeyboardAwareScrollView
          contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 80 }}
          bottomOffset={24}
          keyboardShouldPersistTaps="handled"
        >
          <View style={s.card}>
            <View style={s.row}>
              <Ionicons
                name={hasPin ? "lock-closed" : "lock-open-outline"}
                size={26}
                color={hasPin ? colors.primary : colors.textTertiary}
              />
              <View style={{ flex: 1 }}>
                <Text style={s.cardTitle}>PIN de acesso</Text>
                <Text style={s.cardSub}>
                  {hasPin ? "Ativado · pede ao abrir e após 5 min fora" : "Desativado · o app abre direto"}
                </Text>
              </View>
            </View>
            {!hasPin ? (
              <TouchableOpacity style={s.primaryBtn} onPress={() => start("new")} testID="seg-criar-pin">
                <Text style={s.primaryBtnText}>Criar PIN</Text>
              </TouchableOpacity>
            ) : (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <TouchableOpacity style={[s.outlineBtn, { flex: 1 }]} onPress={() => start("current-change")} testID="seg-trocar-pin">
                  <Text style={s.outlineBtnText}>Trocar PIN</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.dangerBtn, { flex: 1 }]} onPress={() => start("current-remove")} testID="seg-remover-pin">
                  <Text style={s.dangerBtnText}>Remover PIN</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {hasPin && (
            <View style={s.card}>
              <View style={s.row}>
                <Ionicons name="finger-print" size={26} color={bioOk ? colors.primary : colors.textTertiary} />
                <View style={{ flex: 1 }}>
                  <Text style={s.cardTitle}>Digital / rosto</Text>
                  <Text style={s.cardSub}>
                    {bioOk
                      ? "Desbloqueia sem digitar o PIN"
                      : "Indisponível aqui. Cadastre digital/rosto no celular (funciona no APK instalado)."}
                  </Text>
                </View>
                <Switch
                  value={bioOn}
                  onValueChange={toggleBio}
                  disabled={!bioOk}
                  trackColor={{ true: colors.primary, false: colors.border }}
                  testID="seg-bio-switch"
                />
              </View>
            </View>
          )}

          {!!msg && <Text style={s.msg} testID="seg-msg">{msg}</Text>}

          <Text style={s.warn}>
            ⚠️ Não existe recuperação do PIN. Se esquecer, só reinstalando o app e restaurando um backup. Faça backups com frequência (botão ☁️ no Painel).
          </Text>

          <PixCard />
        </KeyboardAwareScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.md, paddingVertical: space.sm },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: "700" },
  padArea: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg },
  stepTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: "800", textAlign: "center" },
  stepSub: { color: colors.textSecondary, fontSize: 14, marginTop: 8, marginBottom: 28, textAlign: "center" },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.lg, gap: space.md },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  cardTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  cardSub: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },
  primaryBtn: { backgroundColor: colors.primary, borderRadius: radius.pill, minHeight: 48, alignItems: "center", justifyContent: "center" },
  primaryBtnText: { color: "#0a0a0a", fontSize: 16, fontWeight: "800" },
  outlineBtn: { borderColor: colors.primary, borderWidth: 1, borderRadius: radius.pill, minHeight: 48, alignItems: "center", justifyContent: "center" },
  outlineBtnText: { color: colors.primary, fontSize: 15, fontWeight: "700" },
  dangerBtn: { borderColor: colors.danger, borderWidth: 1, borderRadius: radius.pill, minHeight: 48, alignItems: "center", justifyContent: "center" },
  dangerBtnText: { color: colors.danger, fontSize: 15, fontWeight: "700" },
  msg: { color: colors.primary, fontSize: 14, textAlign: "center", fontWeight: "600" },
  warn: { color: colors.textTertiary, fontSize: 13, lineHeight: 19 },
});
