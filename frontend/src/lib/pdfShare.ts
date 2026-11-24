// Gera um PDF a partir de HTML e abre o menu de compartilhar (WhatsApp etc).
// No navegador (preview) abre o documento numa nova aba.
import { Alert, Platform } from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

export async function sharePdf(html: string, dialogTitle: string) {
  if (Platform.OS === "web") {
    const w = (globalThis as any).open?.("", "_blank");
    if (w) {
      w.document.write(html);
      w.document.close();
    }
    return;
  }
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle, UTI: "com.adobe.pdf" });
  } else {
    Alert.alert("PDF salvo", uri);
  }
}
