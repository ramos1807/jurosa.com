// Trava do app: pede PIN (ou digital/rosto) ao abrir e depois de 5 min fora.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, View, Text, StyleSheet, Image, Modal } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors } from "@/src/lib/theme";
import { pinStore, bioAvailable, bioAuthenticate } from "@/src/lib/pin";
import { PinPad, PIN_LEN } from "./PinPad";

const LOCK_AFTER_MS = 5 * 60 * 1000;

export function PinGate({ children }: { children: React.ReactNode }) {
  const [checking, setChecking] = useState(true);
  const [locked, setLocked] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState(false);
  const [bio, setBio] = useState(false);
  const leftAt = useRef<number | null>(null);
  const bioRunning = useRef(false);

  const tryBio = useCallback(async () => {
    if (bioRunning.current) return;
    bioRunning.current = true;
    const ok = await bioAuthenticate();
    bioRunning.current = false;
    if (ok) {
      setLocked(false);
      setPin("");
    }
  }, []);

  const lock = useCallback(async () => {
    if (!(await pinStore.hasPin())) return false;
    const useBio = (await pinStore.bioEnabled()) && (await bioAvailable());
    setBio(useBio);
    setPin("");
    setError(false);
    setLocked(true);
    return useBio;
  }, []);

  // Ao abrir o app
  useEffect(() => {
    (async () => {
      const useBio = await lock();
      setChecking(false);
      if (useBio) tryBio();
    })();
  }, [lock, tryBio]);

  // Ao voltar depois de 5 min fora
  useEffect(() => {
    const sub = AppState.addEventListener("change", async (st) => {
      if (st === "background") {
        leftAt.current = Date.now();
      } else if (st === "active" && leftAt.current) {
        const away = Date.now() - leftAt.current;
        leftAt.current = null;
        if (away >= LOCK_AFTER_MS) {
          const useBio = await lock();
          if (useBio) tryBio();
        }
      }
    });
    return () => sub.remove();
  }, [lock, tryBio]);

  const onChange = async (v: string) => {
    setError(false);
    setPin(v);
    if (v.length === PIN_LEN) {
      if (await pinStore.checkPin(v)) {
        setLocked(false);
        setPin("");
      } else {
        setError(true);
        setTimeout(() => setPin(""), 400);
      }
    }
  };

  if (checking) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;

  return (
    <View style={{ flex: 1 }}>
      {children}
      {/* Modal próprio: fica por cima de qualquer outra janela aberta e
          bloqueia o botão voltar do Android. */}
      {locked && (
      <Modal
        visible
        animationType="none"
        transparent={false}
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => {}}
      >
        <SafeAreaView style={s.overlay} testID="pin-lock-screen">
          <Image
            source={require("@/assets/images/jurosa-logo.png")}
            style={s.logo}
            resizeMode="contain"
          />
          <Text style={s.title}>Digite seu PIN</Text>
          <Text style={[s.sub, error && { color: colors.danger }]}>
            {error ? "PIN incorreto, tente de novo" : "Seus dados estão protegidos"}
          </Text>
          <PinPad value={pin} onChange={onChange} error={error} onBio={bio ? tryBio : undefined} />
          <Text style={s.forgot}>
            Esqueceu o PIN? Só reinstalando o app e restaurando um backup.
          </Text>
        </SafeAreaView>
      </Modal>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  logo: { width: 72, height: 72, marginBottom: 16 },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: "800" },
  sub: { color: colors.textSecondary, fontSize: 15, marginTop: 6, marginBottom: 32 },
  forgot: { color: colors.textTertiary, fontSize: 13, textAlign: "center", marginTop: 32 },
});
