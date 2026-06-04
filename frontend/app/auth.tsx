import { useState } from "react";
import {
  View,
  Text,
  Image,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  Alert,
  Linking,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as WebBrowser from "expo-web-browser";
import * as ExpoLinking from "expo-linking";
import { useRouter } from "expo-router";

import { useAuth } from "@/src/lib/auth";
import { colors, radius, space } from "@/src/lib/theme";

WebBrowser.maybeCompleteAuthSession();

type Mode = "login" | "register";

export default function AuthScreen() {
  const router = useRouter();
  const { signIn, signUp, signInWithGoogleSession } = useAuth();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPwd, setShowPwd] = useState(false);

  const onSubmit = async () => {
    if (!email.trim() || !password) {
      Alert.alert("Atenção", "Informe email e senha.");
      return;
    }
    if (mode === "register" && !name.trim()) {
      Alert.alert("Atenção", "Informe seu nome.");
      return;
    }
    if (password.length < 6) {
      Alert.alert("Atenção", "A senha deve ter ao menos 6 caracteres.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "login") {
        await signIn(email.trim().toLowerCase(), password);
      } else {
        await signUp(email.trim().toLowerCase(), password, name.trim());
      }
      router.replace("/");
    } catch (e: any) {
      const msg = (e?.message || "Erro").replace(/[{}"]/g, "");
      Alert.alert(mode === "login" ? "Falha no login" : "Falha no cadastro", msg);
    } finally {
      setBusy(false);
    }
  };

  const onGoogle = async () => {
    setBusy(true);
    try {
      const redirectUrl =
        Platform.OS === "web"
          ? window.location.origin + "/"
          : ExpoLinking.createURL("auth");
      const authUrl = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;

      if (Platform.OS === "web") {
        window.location.href = authUrl;
        return;
      }

      const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUrl);
      if (result.type !== "success" || !result.url) {
        setBusy(false);
        return;
      }
      // Parse session_id from URL (hash ou query)
      const u = result.url;
      const hashPart = u.includes("#") ? u.split("#")[1] : "";
      const queryPart = u.includes("?") ? u.split("?")[1].split("#")[0] : "";
      const sp = new URLSearchParams(hashPart || queryPart);
      const sessionId = sp.get("session_id");
      if (!sessionId) throw new Error("session_id ausente no retorno");
      await signInWithGoogleSession(sessionId);
      router.replace("/");
    } catch (e: any) {
      Alert.alert("Falha no Google", e?.message ?? "Erro");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.safe}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, padding: space.xl, justifyContent: "center" }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={s.brand}>
            <Image
              source={require("../assets/images/credfacil-logo.png")}
              style={s.logoImg}
              resizeMode="contain"
            />
            <Text style={s.tagline}>Controle de cheques e empréstimos</Text>
          </View>

          {/* Segmented login/register */}
          <View style={s.segmented}>
            <TouchableOpacity
              style={[s.seg, mode === "login" && s.segActive]}
              onPress={() => setMode("login")}
              testID="seg-login"
            >
              <Text style={[s.segText, mode === "login" && s.segTextActive]}>Entrar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.seg, mode === "register" && s.segActive]}
              onPress={() => setMode("register")}
              testID="seg-register"
            >
              <Text style={[s.segText, mode === "register" && s.segTextActive]}>Criar conta</Text>
            </TouchableOpacity>
          </View>

          {mode === "register" && (
            <>
              <Text style={s.label}>Seu nome</Text>
              <View style={s.inputWrap}>
                <Ionicons name="person-outline" size={18} color={colors.textTertiary} style={s.icon} />
                <TextInput
                  style={s.input}
                  value={name}
                  onChangeText={setName}
                  placeholder="João da Silva"
                  placeholderTextColor={colors.textTertiary}
                  autoCapitalize="words"
                  testID="auth-name"
                />
              </View>
            </>
          )}

          <Text style={s.label}>Email</Text>
          <View style={s.inputWrap}>
            <Ionicons name="mail-outline" size={18} color={colors.textTertiary} style={s.icon} />
            <TextInput
              style={s.input}
              value={email}
              onChangeText={setEmail}
              placeholder="voce@email.com"
              placeholderTextColor={colors.textTertiary}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              testID="auth-email"
            />
          </View>

          <Text style={s.label}>Senha</Text>
          <View style={s.inputWrap}>
            <Ionicons name="lock-closed-outline" size={18} color={colors.textTertiary} style={s.icon} />
            <TextInput
              style={[s.input, { paddingRight: 44 }]}
              value={password}
              onChangeText={setPassword}
              placeholder={mode === "register" ? "mínimo 6 caracteres" : "Sua senha"}
              placeholderTextColor={colors.textTertiary}
              secureTextEntry={!showPwd}
              autoCapitalize="none"
              autoCorrect={false}
              testID="auth-password"
            />
            <TouchableOpacity onPress={() => setShowPwd((v) => !v)} style={s.eye}>
              <Ionicons name={showPwd ? "eye-off-outline" : "eye-outline"} size={18} color={colors.textTertiary} />
            </TouchableOpacity>
          </View>

          {mode === "register" && (
            <View style={s.trialBanner}>
              <Ionicons name="gift-outline" size={16} color={colors.primary} />
              <Text style={s.trialText}>
                7 dias grátis para testar tudo. Depois R$ 49,99/mês.
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={[s.cta, busy && { opacity: 0.6 }]}
            onPress={onSubmit}
            disabled={busy}
            testID="auth-submit"
          >
            {busy ? (
              <ActivityIndicator color="#0a0a0a" />
            ) : (
              <>
                <Ionicons
                  name={mode === "login" ? "log-in-outline" : "person-add-outline"}
                  size={18}
                  color="#0a0a0a"
                />
                <Text style={s.ctaText}>
                  {mode === "login" ? "Entrar" : "Criar minha conta"}
                </Text>
              </>
            )}
          </TouchableOpacity>

          {/* Divider */}
          <View style={s.dividerWrap}>
            <View style={s.divider} />
            <Text style={s.dividerText}>OU</Text>
            <View style={s.divider} />
          </View>

          <TouchableOpacity
            style={[s.googleBtn, busy && { opacity: 0.6 }]}
            onPress={onGoogle}
            disabled={busy}
            testID="auth-google"
          >
            <Ionicons name="logo-google" size={18} color={colors.textPrimary} />
            <Text style={s.googleText}>Continuar com Google</Text>
          </TouchableOpacity>

          <Text style={s.legal}>
            Ao continuar você concorda com nossos{" "}
            <Text
              style={{ color: colors.primary }}
              onPress={() => Linking.openURL("https://credfacil.app/termos")}
            >
              Termos
            </Text>{" "}
            e Política de Privacidade.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  brand: { alignItems: "center", marginBottom: space.xl },
  logoImg: { width: 180, height: 180, marginBottom: 8 },
  logo: {
    width: 64,
    height: 64,
    borderRadius: 16,
    backgroundColor: "rgba(16,185,129,0.12)",
    borderColor: "rgba(16,185,129,0.3)",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: space.md,
  },
  title: { color: colors.primary, fontSize: 32, fontWeight: "800", letterSpacing: -0.5 },
  tagline: { color: colors.textSecondary, fontSize: 13, marginTop: 4 },
  segmented: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 4,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: space.lg,
  },
  seg: { flex: 1, paddingVertical: 10, alignItems: "center", borderRadius: radius.sm },
  segActive: { backgroundColor: colors.primary },
  segText: { color: colors.textSecondary, fontSize: 14, fontWeight: "600" },
  segTextActive: { color: "#0a0a0a", fontWeight: "700" },
  label: { color: colors.textSecondary, fontSize: 12, marginBottom: 6, marginTop: 12 },
  inputWrap: { position: "relative", justifyContent: "center" },
  icon: { position: "absolute", left: 12, zIndex: 1 },
  input: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingLeft: 42,
    paddingRight: 14,
    paddingVertical: 13,
    color: colors.textPrimary,
    fontSize: 15,
  },
  eye: { position: "absolute", right: 12 },
  trialBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 14,
    padding: 12,
    backgroundColor: "rgba(16,185,129,0.08)",
    borderColor: "rgba(16,185,129,0.3)",
    borderWidth: 1,
    borderRadius: radius.md,
  },
  trialText: { color: colors.primary, fontSize: 12, fontWeight: "600", flex: 1 },
  cta: {
    marginTop: space.lg,
    backgroundColor: colors.primary,
    paddingVertical: 15,
    borderRadius: radius.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  ctaText: { color: "#0a0a0a", fontSize: 15, fontWeight: "700" },
  dividerWrap: { flexDirection: "row", alignItems: "center", gap: 12, marginVertical: space.lg },
  divider: { flex: 1, height: 1, backgroundColor: colors.border },
  dividerText: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1, fontWeight: "700" },
  googleBtn: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    paddingVertical: 14,
    borderRadius: radius.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  googleText: { color: colors.textPrimary, fontSize: 15, fontWeight: "600" },
  legal: {
    color: colors.textTertiary,
    fontSize: 11,
    textAlign: "center",
    marginTop: space.lg,
    lineHeight: 16,
  },
});
