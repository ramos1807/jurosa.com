import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  Modal,
  Platform,
  Alert,
  ActivityIndicator,
  RefreshControl,
  ScrollView as SheetScroll,
} from "react-native";
import { KeyboardAvoidingView as KbAvoid } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius, space } from "@/src/lib/theme";
import { getAuthToken } from "@/src/lib/api";

// Folha do editor sobe junto com o teclado.
const kbBehavior = Platform.OS === "ios" ? "padding" : "height";
const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;
const authH = (): Record<string, string> => {
  const t = getAuthToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
};

type Cor = "amarelo" | "verde" | "azul" | "rosa" | "cinza";
type Nota = {
  id: string;
  titulo: string;
  corpo: string;
  cor: Cor;
  pinned: boolean;
  created_at: string;
  updated_at: string;
};

const CORES: { id: Cor; bg: string; border: string; chip: string }[] = [
  {
    id: "amarelo",
    bg: "rgba(245,158,11,0.10)",
    border: "rgba(245,158,11,0.45)",
    chip: "#F59E0B",
  },
  {
    id: "verde",
    bg: "rgba(16,185,129,0.10)",
    border: "rgba(16,185,129,0.45)",
    chip: "#FF6B35",
  },
  {
    id: "azul",
    bg: "rgba(59,130,246,0.10)",
    border: "rgba(59,130,246,0.45)",
    chip: "#3B82F6",
  },
  {
    id: "rosa",
    bg: "rgba(236,72,153,0.10)",
    border: "rgba(236,72,153,0.45)",
    chip: "#EC4899",
  },
  {
    id: "cinza",
    bg: "rgba(148,163,184,0.10)",
    border: "rgba(148,163,184,0.45)",
    chip: "#94A3B8",
  },
];

const corStyle = (c: Cor) => CORES.find((x) => x.id === c) ?? CORES[0];

const formatWhen = (iso: string): string => {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const mo = String(d.getMonth() + 1).padStart(2, "0");
    return `${dd}/${mo} ${hh}:${mm}`;
  } catch {
    return "";
  }
};

export default function NotasScreen() {
  const router = useRouter();
  const [list, setList] = useState<Nota[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [editing, setEditing] = useState<Nota | null>(null);
  const [titulo, setTitulo] = useState("");
  const [corpo, setCorpo] = useState("");
  const [cor, setCor] = useState<Cor>("amarelo");
  const [pinned, setPinned] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDel, setConfirmDel] = useState<Nota | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${BASE}/api/notas`, { headers: authH() });
      const data = (await r.json()) as Nota[];
      setList(Array.isArray(data) ? data : []);
    } catch (e) {
      console.warn(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const openNew = () => {
    setEditing({
      id: "",
      titulo: "",
      corpo: "",
      cor: "amarelo",
      pinned: false,
      created_at: "",
      updated_at: "",
    });
    setTitulo("");
    setCorpo("");
    setCor("amarelo");
    setPinned(false);
  };

  const openEdit = (n: Nota) => {
    setEditing(n);
    setTitulo(n.titulo || "");
    setCorpo(n.corpo || "");
    setCor((n.cor as Cor) || "amarelo");
    setPinned(!!n.pinned);
  };

  const close = () => {
    setEditing(null);
    setTitulo("");
    setCorpo("");
    setCor("amarelo");
    setPinned(false);
  };

  const save = async () => {
    if (!titulo.trim() && !corpo.trim()) {
      Alert.alert("Atenção", "A nota está vazia.");
      return;
    }
    setSaving(true);
    try {
      const isNew = !editing || !editing.id;
      const url = isNew
        ? `${BASE}/api/notas`
        : `${BASE}/api/notas/${editing!.id}`;
      const method = isNew ? "POST" : "PATCH";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json", ...authH() },
        body: JSON.stringify({
          titulo: titulo.trim(),
          corpo: corpo.trim(),
          cor,
          pinned,
        }),
      });
      if (!res.ok) throw new Error("Falha ao salvar nota");
      close();
      await load();
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally {
      setSaving(false);
    }
  };

  const togglePin = async (n: Nota) => {
    try {
      await fetch(`${BASE}/api/notas/${n.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authH() },
        body: JSON.stringify({ pinned: !n.pinned }),
      });
      await load();
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    }
  };

  const doDelete = async (n: Nota) => {
    try {
      await fetch(`${BASE}/api/notas/${n.id}`, {
        method: "DELETE",
        headers: authH(),
      });
      setConfirmDel(null);
      await load();
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>Bloco de notas</Text>
        <TouchableOpacity
          onPress={openNew}
          style={styles.iconBtn}
          testID="add-nota"
        >
          <Ionicons name="add-circle" size={26} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(n) => n.id}
          contentContainerStyle={{
            paddingHorizontal: space.lg,
            paddingTop: space.sm,
            paddingBottom: 100,
          }}
          ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons
                name="document-text-outline"
                size={48}
                color={colors.textTertiary}
              />
              <Text style={styles.emptyText}>Nenhuma nota ainda</Text>
              <Text style={styles.emptyHint}>Toque em + para criar</Text>
            </View>
          }
          renderItem={({ item }) => {
            const c = corStyle(item.cor);
            return (
              <TouchableOpacity
                style={[
                  styles.notaCard,
                  { backgroundColor: c.bg, borderColor: c.border },
                ]}
                onPress={() => openEdit(item)}
                activeOpacity={0.85}
                testID={`nota-${item.id}`}
              >
                <View style={styles.notaHead}>
                  <View
                    style={[styles.colorDot, { backgroundColor: c.chip }]}
                  />
                  {item.titulo ? (
                    <Text style={styles.notaTitulo} numberOfLines={1}>
                      {item.titulo}
                    </Text>
                  ) : (
                    <Text
                      style={[
                        styles.notaTitulo,
                        { color: colors.textTertiary, fontStyle: "italic" },
                      ]}
                      numberOfLines={1}
                    >
                      (sem título)
                    </Text>
                  )}
                  <TouchableOpacity
                    style={styles.pinBtn}
                    onPress={() => togglePin(item)}
                    testID={`pin-${item.id}`}
                  >
                    <Ionicons
                      name={item.pinned ? "bookmark" : "bookmark-outline"}
                      size={18}
                      color={item.pinned ? c.chip : colors.textTertiary}
                    />
                  </TouchableOpacity>
                </View>
                {!!item.corpo && (
                  <Text style={styles.notaCorpo} numberOfLines={6}>
                    {item.corpo}
                  </Text>
                )}
                <View style={styles.notaFoot}>
                  <Text style={styles.notaMeta}>
                    {formatWhen(item.updated_at || item.created_at)}
                  </Text>
                  <TouchableOpacity
                    onPress={() => setConfirmDel(item)}
                    style={styles.delBtn}
                    testID={`del-${item.id}`}
                  >
                    <Ionicons name="trash" size={13} color="#fff" />
                    <Text style={styles.delBtnText}>Apagar</Text>
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}

      {/* Editor */}
      <Modal
        visible={!!editing}
        animationType="slide"
        transparent
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={close}
      >
        <KbAvoid behavior={kbBehavior} keyboardVerticalOffset={16} style={{ flex: 1, justifyContent: "flex-end" }}>
          <TouchableOpacity
            style={{
              ...StyleSheet.absoluteFillObject,
              backgroundColor: "rgba(0,0,0,0.6)",
            }}
            onPress={close}
          />
          <View style={[styles.sheet, { maxHeight: "92%", flexShrink: 1 }]}>
            <SheetScroll
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 16 }}
              testID="nota-editor-sheet"
            >
              <View style={styles.drag} />
              <Text style={styles.sheetTitle}>
                {editing?.id ? "Editar nota" : "Nova nota"}
              </Text>

              <Text style={styles.fieldLabel}>Título (opcional)</Text>
              <TextInput
                style={styles.input}
                value={titulo}
                onChangeText={setTitulo}
                placeholder="ex: ligar p/ João, comprar talão..."
                placeholderTextColor={colors.textTertiary}
                testID="nota-titulo"
                maxLength={80}
              />

              <Text style={styles.fieldLabel}>Anotação</Text>
              <TextInput
                style={[styles.input, styles.inputBody]}
                value={corpo}
                onChangeText={setCorpo}
                placeholder="Escreva aqui..."
                placeholderTextColor={colors.textTertiary}
                multiline
                numberOfLines={6}
                textAlignVertical="top"
                testID="nota-corpo"
              />

              <Text style={styles.fieldLabel}>Cor</Text>
              <View style={styles.coresRow}>
                {CORES.map((c) => (
                  <TouchableOpacity
                    key={c.id}
                    onPress={() => setCor(c.id)}
                    style={[
                      styles.colorPick,
                      { backgroundColor: c.chip },
                      cor === c.id && styles.colorPickActive,
                    ]}
                    testID={`cor-${c.id}`}
                  >
                    {cor === c.id && (
                      <Ionicons name="checkmark" size={14} color="#fff" />
                    )}
                  </TouchableOpacity>
                ))}
              </View>

              <TouchableOpacity
                style={[
                  styles.pinRow,
                  pinned && {
                    borderColor: colors.warning,
                    backgroundColor: "rgba(245,158,11,0.08)",
                  },
                ]}
                onPress={() => setPinned((v) => !v)}
                testID="nota-pin"
              >
                <Ionicons
                  name={pinned ? "bookmark" : "bookmark-outline"}
                  size={20}
                  color={pinned ? colors.warning : colors.textTertiary}
                />
                <Text
                  style={[
                    styles.pinText,
                    pinned && { color: colors.warning },
                  ]}
                >
                  Fixar no topo
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.saveBtn, saving && { opacity: 0.6 }]}
                disabled={saving}
                onPress={save}
                testID="nota-salvar"
              >
                {saving ? (
                  <ActivityIndicator color="#0a0a0a" />
                ) : (
                  <Text style={styles.saveBtnText}>Salvar</Text>
                )}
              </TouchableOpacity>
            </SheetScroll>
          </View>
        </KbAvoid>
      </Modal>

      {/* Confirm delete */}
      <Modal
        visible={!!confirmDel}
        animationType="fade"
        transparent
        onRequestClose={() => setConfirmDel(null)}
      >
        <View style={styles.confirmOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            onPress={() => setConfirmDel(null)}
            activeOpacity={1}
          />
          <View style={styles.confirmBox}>
            <View style={styles.confirmIconWrap}>
              <Ionicons name="trash" size={22} color={colors.danger} />
            </View>
            <Text style={styles.confirmTitle}>Apagar nota?</Text>
            <Text style={styles.confirmDesc}>
              {confirmDel?.titulo || confirmDel?.corpo?.slice(0, 60) || ""}
            </Text>
            <View style={{ height: space.md }} />
            <TouchableOpacity
              style={[styles.confirmBtn, { backgroundColor: colors.danger }]}
              onPress={() => confirmDel && doDelete(confirmDel)}
            >
              <Ionicons name="trash" size={18} color="#fff" />
              <Text style={[styles.confirmBtnText, { color: "#fff" }]}>
                Apagar
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.confirmBtn}
              onPress={() => setConfirmDel(null)}
            >
              <Text
                style={[
                  styles.confirmBtnText,
                  { color: colors.textSecondary },
                ]}
              >
                Cancelar
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  iconBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: "700" },
  notaCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.md,
  },
  notaHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  colorDot: { width: 10, height: 10, borderRadius: 5 },
  notaTitulo: {
    color: colors.textPrimary,
    fontWeight: "800",
    fontSize: 14,
    flex: 1,
  },
  pinBtn: { padding: 4 },
  notaCorpo: {
    color: colors.textPrimary,
    fontSize: 13,
    marginTop: 6,
    lineHeight: 18,
  },
  notaFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
  },
  notaMeta: { color: colors.textTertiary, fontSize: 11 },
  delBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.danger,
  },
  delBtnText: { color: "#fff", fontSize: 11, fontWeight: "700" },
  empty: { alignItems: "center", marginTop: 60, gap: 6 },
  emptyText: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "700",
    marginTop: 8,
  },
  emptyHint: { color: colors.textTertiary, fontSize: 12 },
  // editor sheet
  sheet: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: space.xl,
    paddingBottom: space.xxl,
  },
  drag: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: "center",
    marginBottom: space.lg,
  },
  sheetTitle: {
    color: colors.textPrimary,
    fontSize: 20,
    fontWeight: "700",
    marginBottom: space.md,
  },
  fieldLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    marginBottom: 6,
    marginTop: 12,
  },
  input: {
    backgroundColor: colors.inputBg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 12,
    color: colors.textPrimary,
    fontSize: 15,
  },
  inputBody: { minHeight: 120, paddingTop: 12 },
  coresRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  colorPick: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "transparent",
  },
  colorPickActive: { borderColor: "#fff" },
  pinRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
    padding: 12,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  pinText: { color: colors.textSecondary, fontSize: 13, flex: 1 },
  saveBtn: {
    marginTop: space.lg,
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: "center",
  },
  saveBtnText: { color: "#0a0a0a", fontWeight: "700", fontSize: 15 },
  // confirm
  confirmOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
    justifyContent: "center",
    paddingHorizontal: space.xl,
  },
  confirmBox: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: space.xl,
  },
  confirmIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: space.md,
    backgroundColor: "rgba(239,68,68,0.15)",
  },
  confirmTitle: {
    color: colors.textPrimary,
    fontSize: 17,
    fontWeight: "800",
    textAlign: "center",
  },
  confirmDesc: {
    color: colors.textSecondary,
    fontSize: 13,
    textAlign: "center",
    marginTop: 4,
  },
  confirmBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 13,
    borderRadius: radius.md,
    marginTop: 8,
  },
  confirmBtnText: { fontSize: 14, fontWeight: "700" },
});
