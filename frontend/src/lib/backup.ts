// Backup/restore for offline Juro.SA.
// Exports all local data to a JSON file (and offers Share). Imports from a
// JSON file picked by the user, replacing current data.

import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as DocumentPicker from "expo-document-picker";
import { Platform } from "react-native";

import { localdb } from "./localdb";

const nowStamp = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}`;
};

export async function exportBackup(): Promise<void> {
  const payload = await localdb.exportAll();
  const json = JSON.stringify(payload, null, 2);
  const filename = `jurosa-backup-${nowStamp()}.json`;

  if (Platform.OS === "web") {
    try {
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      throw new Error("Falha ao gerar backup no navegador.");
    }
    return;
  }

  const dir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
  if (!dir) throw new Error("Armazenamento indisponível neste dispositivo.");
  const fileUri = `${dir}${filename}`;
  await FileSystem.writeAsStringAsync(fileUri, json, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(fileUri, {
      mimeType: "application/json",
      dialogTitle: "Salvar backup Juro.SA",
      UTI: "public.json",
    });
  }
}

export async function importBackup(): Promise<
  { clients: number; operations: number } | null
> {
  if (Platform.OS === "web") {
    return await new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "application/json,.json";
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) {
          resolve(null);
          return;
        }
        try {
          const text = await file.text();
          const data = JSON.parse(text);
          const r = await localdb.importAll(data);
          resolve(r);
        } catch {
          reject(new Error("Arquivo inválido ou corrompido."));
        }
      };
      input.click();
    });
  }

  const pick = await DocumentPicker.getDocumentAsync({
    type: ["application/json", "text/plain"],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (pick.canceled) return null;
  const asset = pick.assets?.[0];
  if (!asset?.uri) return null;

  const content = await FileSystem.readAsStringAsync(asset.uri, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  let data: any;
  try {
    data = JSON.parse(content);
  } catch {
    throw new Error("Arquivo inválido: não é um JSON válido.");
  }
  if (!data || typeof data !== "object") {
    throw new Error("Arquivo inválido: formato incorreto.");
  }
  const r = await localdb.importAll(data);
  return r;
}
