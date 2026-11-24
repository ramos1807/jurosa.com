// PIN local do app (offline). Guardado como hash SHA-256 com sal.
// Nativo: expo-secure-store. Web (preview): AsyncStorage.
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import * as LocalAuthentication from "expo-local-authentication";

const K_PIN = "jurosa_pin_hash";
const K_SALT = "jurosa_pin_salt";
const K_BIO = "jurosa_pin_bio";

const getItem = (k: string) =>
  Platform.OS === "web" ? AsyncStorage.getItem(k) : SecureStore.getItemAsync(k);
const setItem = (k: string, v: string) =>
  Platform.OS === "web" ? AsyncStorage.setItem(k, v) : SecureStore.setItemAsync(k, v);
const delItem = (k: string) =>
  Platform.OS === "web" ? AsyncStorage.removeItem(k) : SecureStore.deleteItemAsync(k);

const hash = (pin: string, salt: string) =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);

export const pinStore = {
  hasPin: async () => !!(await getItem(K_PIN)),

  setPin: async (pin: string) => {
    const salt = Crypto.randomUUID();
    await setItem(K_SALT, salt);
    await setItem(K_PIN, await hash(pin, salt));
  },

  checkPin: async (pin: string) => {
    const [stored, salt] = await Promise.all([getItem(K_PIN), getItem(K_SALT)]);
    if (!stored || !salt) return false;
    return (await hash(pin, salt)) === stored;
  },

  removePin: async () => {
    await Promise.all([delItem(K_PIN), delItem(K_SALT), delItem(K_BIO)]);
  },

  bioEnabled: async () => (await getItem(K_BIO)) === "1",
  setBioEnabled: (on: boolean) => (on ? setItem(K_BIO, "1") : delItem(K_BIO)),
};

// Digital / rosto disponível e cadastrado no aparelho?
export const bioAvailable = async () => {
  if (Platform.OS === "web") return false;
  try {
    const [hw, enrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    return hw && enrolled;
  } catch {
    return false;
  }
};

export const bioAuthenticate = async () => {
  try {
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage: "Desbloquear Juro.SA",
      cancelLabel: "Usar PIN",
      disableDeviceFallback: true,
    });
    return r.success;
  } catch {
    return false;
  }
};
