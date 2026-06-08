// Registro de push notification (Emergent-managed)
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import * as Device from "expo-device";

import { getAuthToken } from "./api";

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;

/**
 * Pede permissão e registra o token nativo no backend.
 * Falha silenciosamente (push é "nice to have", não bloqueia o login).
 */
export async function registerForPush(userId: string): Promise<void> {
  if (Platform.OS === "web") return;
  if (!Device.isDevice) return; // Não funciona em simulador
  if (!BASE) return;

  try {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== "granted") {
      console.log("[push] permissão negada");
      return;
    }

    const tokenResp = await Notifications.getDevicePushTokenAsync();
    const deviceToken = tokenResp?.data;
    if (!deviceToken) return;

    const t = getAuthToken();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (t) headers.Authorization = `Bearer ${t}`;

    const res = await fetch(`${BASE}/api/register-push`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        user_id: userId,
        platform: Platform.OS,
        device_token: String(deviceToken),
      }),
    });
    if (!res.ok) {
      console.warn("[push] register failed:", res.status);
    }
  } catch (e) {
    console.warn("[push] register error:", e);
  }
}
