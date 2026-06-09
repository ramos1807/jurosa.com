import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import * as Notifications from "expo-notifications";
import * as Linking from "expo-linking";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { useEffect } from "react";
import { Platform, View, ActivityIndicator } from "react-native";

import { useIconFonts } from "@/src/hooks/use-icon-fonts";
import { AuthProvider, useAuth } from "@/src/lib/auth";
import { colors } from "@/src/lib/theme";
import { registerForPush } from "@/src/lib/push";

SplashScreen.preventAutoHideAsync();

// Handler de foreground (mostra a notificação enquanto o app está aberto)
if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

// Canal Android (precisa existir antes da notificação chegar)
if (Platform.OS === "android") {
  Notifications.setNotificationChannelAsync("default", {
    name: "Default",
    importance: Notifications.AndroidImportance.MAX,
    sound: "default",
  }).catch(() => {});
}

function RootStackGuard() {
  const { user, loading, signInWithGoogleSession } = useAuth();
  const router = useRouter();
  const segments = useSegments();

  // Web: detect ?session_id=... or #session_id=... on mount
  useEffect(() => {
    if (Platform.OS !== "web") return;
    try {
      const hash = (window.location.hash || "").replace(/^#/, "");
      const query = (window.location.search || "").replace(/^\?/, "");
      const params = new URLSearchParams(hash || query);
      const sid = params.get("session_id");
      if (sid) {
        // clean URL fragment immediately
        try {
          window.history.replaceState(null, "", window.location.pathname);
        } catch {}
        signInWithGoogleSession(sid).catch(() => {});
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Redirect logic based on auth state
  useEffect(() => {
    if (loading) return;
    const inAuthScreen = segments[0] === "auth";
    if (!user && !inAuthScreen) {
      router.replace("/auth");
    } else if (user && inAuthScreen) {
      router.replace("/");
    }
  }, [user, loading, segments, router]);

  // Push notification tap handlers (warm + cold start)
  useEffect(() => {
    if (Platform.OS === "web") return;

    // Tap quando app está aberto
    const tapSub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = (response.notification.request.content.data || {}) as any;
      const url: string | undefined = data.deeplink || data.action_url;
      if (!url) return;
      if (url.startsWith("http")) Linking.openURL(url);
      else router.push(url as any);
    });

    // Tap que abriu o app (cold start)
    Notifications.getLastNotificationResponseAsync().then((response) => {
      if (!response) return;
      const data = (response.notification.request.content.data || {}) as any;
      const url: string | undefined = data.deeplink || data.action_url;
      if (!url) return;
      if (url.startsWith("http")) Linking.openURL(url);
      else router.push(url as any);
    });

    return () => {
      tapSub.remove();
    };
  }, [router]);

  // Registra/atualiza o token de push do usuário sempre que logar/abrir o app
  useEffect(() => {
    if (!user) return;
    registerForPush(user.id).catch(() => {});
  }, [user]);

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}

export default function RootLayout() {
  const [loaded, error] = useIconFonts();

  useEffect(() => {
    if (loaded || error) {
      SplashScreen.hideAsync();
    }
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <KeyboardProvider>
      <AuthProvider>
        <RootStackGuard />
      </AuthProvider>
    </KeyboardProvider>
  );
}
