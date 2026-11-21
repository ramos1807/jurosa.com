import { Redirect } from "expo-router";

// Empréstimos removidos da versão offline.
export default function Legacy() {
  return <Redirect href="/(tabs)" />;
}
