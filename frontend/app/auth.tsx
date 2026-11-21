import { Redirect } from "expo-router";

// Legacy screen — not available in offline mode. Redirect to home.
export default function Legacy() {
  return <Redirect href="/(tabs)" />;
}
