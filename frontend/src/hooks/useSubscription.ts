import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Platform } from "react-native";

import { api } from "@/src/lib/api";

// Carregamento condicional do expo-iap (não disponível em web/Expo Go)
let IAP: any = null;
let iapLoadError: Error | null = null;
const canUseIAP = Platform.OS === "android";
if (canUseIAP) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    IAP = require("expo-iap");
  } catch (e) {
    iapLoadError = e as Error;
  }
}

export const PRODUCT_ID = "juro_premium_mensal";

export type PlanInfo = {
  plan_status: "trial" | "active" | "expired" | "owner";
  trial_ends_at: string | null;
  plan_renews_at: string | null;
  days_left: number;
  is_active: boolean;
  preco: number;
};

export function useSubscription() {
  const [plan, setPlan] = useState<PlanInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [purchasing, setPurchasing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [priceText, setPriceText] = useState<string | null>(null);
  const initRef = useRef(false);

  const refreshPlan = useCallback(async () => {
    try {
      const p = await api.getPlan();
      setPlan(p as PlanInfo);
    } catch (e) {
      console.warn("[premium] getPlan", e);
    }
  }, []);

  // Inicializa conexão IAP (somente Android) e listeners
  useEffect(() => {
    let purchaseSub: any = null;
    let errorSub: any = null;
    let mounted = true;

    const init = async () => {
      try {
        await refreshPlan();
        if (canUseIAP && IAP && !initRef.current) {
          initRef.current = true;
          try {
            await IAP.initConnection();
          } catch (e) {
            console.warn("[premium] initConnection failed", e);
          }

          // Carregar preço local da loja
          try {
            const products = await IAP.getSubscriptions
              ? await IAP.getSubscriptions({ skus: [PRODUCT_ID] })
              : await IAP.requestProducts?.({ skus: [PRODUCT_ID], type: "subs" });
            if (Array.isArray(products) && products.length > 0) {
              const p0 = products[0];
              const localized =
                p0?.localizedPrice ??
                p0?.subscriptionOfferDetails?.[0]?.pricingPhases?.pricingPhaseList?.[0]?.formattedPrice ??
                null;
              if (localized && mounted) setPriceText(localized);
            }
          } catch (e) {
            console.warn("[premium] getSubscriptions failed", e);
          }

          // Processa compras pendentes ao abrir o app
          try {
            const pending = (await IAP.getAvailablePurchases?.()) || [];
            for (const p of pending) {
              if (p.productId === PRODUCT_ID) {
                await sendToBackend(p);
              }
            }
          } catch (e) {
            console.warn("[premium] flush pending failed", e);
          }

          // Listener de updates
          if (IAP.purchaseUpdatedListener) {
            purchaseSub = IAP.purchaseUpdatedListener(async (purchase: any) => {
              try {
                await sendToBackend(purchase);
              } catch (e) {
                console.warn("[premium] purchase update handler", e);
              }
            });
          }
          if (IAP.purchaseErrorListener) {
            errorSub = IAP.purchaseErrorListener((err: any) => {
              console.warn("[premium] purchase error", err);
              if (err?.code !== "E_USER_CANCELLED") {
                Alert.alert("Não foi possível concluir a compra", err?.message || "Tente novamente.");
              }
              setPurchasing(false);
            });
          }
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };

    init();
    return () => {
      mounted = false;
      try {
        purchaseSub?.remove?.();
      } catch {}
      try {
        errorSub?.remove?.();
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sendToBackend = useCallback(
    async (purchase: any) => {
      try {
        const token =
          purchase?.purchaseToken ??
          purchase?.purchaseTokenAndroid ??
          purchase?.transactionReceipt ??
          null;
        if (!token) {
          console.warn("[premium] no token on purchase", purchase);
          return;
        }
        const res = await api.verifyIAP(PRODUCT_ID, token);
        if (res.is_active) {
          await refreshPlan();
          // Finaliza/acknowledge a transação no Google Play
          try {
            if (IAP?.finishTransaction) {
              await IAP.finishTransaction({ purchase, isConsumable: false });
            } else if (IAP?.finishTransactionAsync) {
              await IAP.finishTransactionAsync(purchase, false);
            } else if (IAP?.acknowledgePurchaseAndroid) {
              await IAP.acknowledgePurchaseAndroid(token);
            }
          } catch (e) {
            console.warn("[premium] finishTransaction failed", e);
          }
        }
      } finally {
        setPurchasing(false);
      }
    },
    [refreshPlan],
  );

  const subscribe = useCallback(async () => {
    if (!canUseIAP || !IAP) {
      Alert.alert(
        "Disponível só no Android",
        "A assinatura é processada via Google Play. Use o app instalado em um celular Android.",
      );
      return;
    }
    setPurchasing(true);
    try {
      if (IAP.requestSubscription) {
        await IAP.requestSubscription({ sku: PRODUCT_ID });
      } else if (IAP.requestPurchase) {
        await IAP.requestPurchase({ sku: PRODUCT_ID, type: "subs" });
      } else {
        throw new Error("Método de compra não disponível na versão atual da lib.");
      }
    } catch (e: any) {
      console.warn("[premium] requestSubscription", e);
      if (e?.code !== "E_USER_CANCELLED") {
        Alert.alert("Erro", e?.message ?? "Não foi possível iniciar a compra.");
      }
      setPurchasing(false);
    }
  }, []);

  const restore = useCallback(async () => {
    if (!canUseIAP || !IAP) {
      // Mesmo sem IAP no aparelho, pede ao backend pra reavaliar com o token salvo
      setRestoring(true);
      try {
        await api.refreshIAP().catch(() => null);
        await refreshPlan();
      } finally {
        setRestoring(false);
      }
      return;
    }
    setRestoring(true);
    try {
      const purchases = (await IAP.getAvailablePurchases?.()) || [];
      const found = purchases.find((p: any) => p.productId === PRODUCT_ID);
      if (!found) {
        Alert.alert(
          "Nenhuma assinatura encontrada",
          "Não localizamos uma assinatura para restaurar nesta conta Google.",
        );
      } else {
        await sendToBackend(found);
        Alert.alert("Assinatura restaurada!", "Seu acesso Premium foi reativado.");
      }
    } catch (e: any) {
      console.warn("[premium] restore", e);
      Alert.alert("Erro", e?.message ?? "Não foi possível restaurar.");
    } finally {
      setRestoring(false);
    }
  }, [refreshPlan, sendToBackend]);

  return {
    plan,
    loading,
    purchasing,
    restoring,
    priceText,
    iapAvailable: canUseIAP && !!IAP,
    iapLoadError,
    subscribe,
    restore,
    refreshPlan,
  };
}
