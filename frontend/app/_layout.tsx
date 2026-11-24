import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { useEffect } from "react";

import { useIconFonts } from "@/src/hooks/use-icon-fonts";
import { installOfflineFetchShim } from "@/src/lib/offline-fetch-shim";
import { PinGate } from "@/src/components/PinGate";

// Activate the offline fetch shim exactly once, before any screen can run.
installOfflineFetchShim();

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useIconFonts();

  useEffect(() => {
    if (loaded || error) {
      SplashScreen.hideAsync();
    }
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <KeyboardProvider statusBarTranslucent navigationBarTranslucent>
      <PinGate>
        <Stack screenOptions={{ headerShown: false }} />
      </PinGate>
    </KeyboardProvider>
  );
}
