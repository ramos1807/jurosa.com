import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  FlatList,
  Alert,
  Modal,
  Platform,
  Linking,
  ScrollView,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Contacts from "expo-contacts";

import { api, Client } from "@/src/lib/api";
import { formatCPF, formatPhone } from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

export default function Clientes() {
  const router = useRouter();
  const [clientes, setClientes] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [cpf, setCpf] = useState("");
  const [telefone, setTelefone] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await api.listClients();
      setClientes(list);
    } catch (e) {
      console.warn(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const resetForm = () => {
    setNome("");
    setCpf("");
    setTelefone("");
    setEditingId(null);
  };

  const closeModal = () => {
    setShowAdd(false);
    resetForm();
  };

  const openEdit = (c: Client) => {
    setEditingId(c.id);
    setNome(c.nome || "");
    setCpf(c.cpf || "");
    setTelefone(c.telefone || "");
    setShowAdd(true);
  };

  const saveClient = async () => {
    if (!nome.trim()) {
      Alert.alert("Atenção", "Informe o nome do cliente.");
      return;
    }
    setSaving(true);
    try {
      if (editingId) {
        await api.updateClient(editingId, {
          nome: nome.trim(),
          cpf,
          telefone,
        });
      } else {
        await api.createClient({ nome: nome.trim(), cpf, telefone });
      }
      closeModal();
      await load();
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally {
      setSaving(false);
    }
  };

  const importFromContacts = async () => {
    if (Platform.OS === "web") {
      Alert.alert(
        "Indisponível no navegador",
        "Importar da agenda só funciona no app instalado no celular.",
      );
      return;
    }
    try {
      let { status, canAskAgain } = await Contacts.getPermissionsAsync();
      if (status !== "granted" && canAskAgain) {
        const req = await Contacts.requestPermissionsAsync();
        status = req.status;
        canAskAgain = req.canAskAgain;
      }
      if (status !== "granted") {
        Alert.alert(
          "Permissão negada",
          "Para importar contatos preciso de acesso à sua agenda.",
          canAskAgain
            ? [{ text: "OK" }]
            : [
                { text: "Cancelar", style: "cancel" },
                { text: "Abrir Ajustes", onPress: () => Linking.openSettings() },
              ],
        );
        return;
      }
      const picked = await Contacts.presentContactPickerAsync();
      if (!picked) return;
      const fullName =
        picked.name ||
        [picked.firstName, picked.middleName, picked.lastName].filter(Boolean).join(" ").trim();
      const phone = picked.phoneNumbers?.[0]?.number ?? "";
      setNome(fullName || "");
      setTelefone(phone);
      setCpf("");
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Não foi possível abrir a agenda.");
    }
  };

  const deleteClient = (c: Client) => {
    Alert.alert("Excluir cliente?", c.nome, [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Excluir",
        style: "destructive",
        onPress: async () => {
          try {
            await api.deleteClient(c.id);
            load();
          } catch (e: any) {
            Alert.alert("Erro", e?.message ?? "Falha");
          }
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Clientes</Text>
          <Text style={styles.subtitle}>{clientes.length} cadastrados</Text>
        </View>
        <TouchableOpacity
          style={styles.addFab}
          onPress={() => {
            resetForm();
            setShowAdd(true);
          }}
          testID="btn-add-cliente"
        >
          <Ionicons name="add" size={22} color="#0a0a0a" />
        </TouchableOpacity>
      </View>

      <FlatList
        data={clientes}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
        ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
        ListEmptyComponent={
          !loading ? (
            <View style={styles.empty}>
              <Ionicons name="people-outline" size={48} color={colors.textTertiary} />
              <Text style={styles.emptyText}>Nenhum cliente ainda</Text>
              <Text style={styles.emptyHint}>Toque em + para cadastrar</Text>
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.card}
            testID={`cliente-${item.id}`}
            onPress={() => router.push(`/cliente/${item.id}`)}
            activeOpacity={0.7}
          >
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{item.nome.charAt(0).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardName}>{item.nome}</Text>
              <Text style={styles.cardMeta}>
                {item.cpf || "—"} {item.telefone ? ` · ${item.telefone}` : ""}
              </Text>
              <Text style={styles.cardHint}>Toque para ver o histórico</Text>
            </View>
            <TouchableOpacity
              onPress={() => openEdit(item)}
              style={styles.iconAction}
              testID={`edit-cliente-${item.id}`}
            >
              <Ionicons name="create-outline" size={18} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => deleteClient(item)}
              style={styles.iconAction}
              testID={`del-cliente-${item.id}`}
            >
              <Ionicons name="trash-outline" size={18} color={colors.danger} />
            </TouchableOpacity>
          </TouchableOpacity>
        )}
      />

      <Modal visible={showAdd} animationType="slide" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={closeModal}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={16} style={{ flex: 1, justifyContent: "flex-end" }}>
          <TouchableOpacity style={styles.modalBackdrop} onPress={closeModal} />
          <ScrollView
            style={{ flexGrow: 0, maxHeight: "90%" }}
            contentContainerStyle={styles.modalSheet}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            testID="cliente-sheet"
          >
            <View style={styles.dragHandle} />
            <Text style={styles.modalTitle}>
              {editingId ? "Editar Cliente" : "Novo Cliente"}
            </Text>

            {!editingId && (
              <TouchableOpacity
                style={styles.importBtn}
                onPress={importFromContacts}
                testID="modal-import-agenda"
              >
                <Ionicons name="people-circle-outline" size={18} color={colors.primary} />
                <Text style={styles.importBtnText}>Importar da agenda do celular</Text>
              </TouchableOpacity>
            )}

            <Text style={styles.fieldLabel}>Nome*</Text>
            <TextInput
              style={styles.input}
              value={nome}
              onChangeText={setNome}
              placeholder="Nome completo"
              placeholderTextColor={colors.textTertiary}
              testID="modal-cliente-nome"
            />

            <Text style={styles.fieldLabel}>CPF</Text>
            <TextInput
              style={styles.input}
              value={cpf}
              onChangeText={(t) => setCpf(formatCPF(t))}
              keyboardType="numeric"
              placeholder="000.000.000-00"
              placeholderTextColor={colors.textTertiary}
              testID="modal-cliente-cpf"
            />

            <Text style={styles.fieldLabel}>Telefone</Text>
            <TextInput
              style={styles.input}
              value={telefone}
              onChangeText={(t) => setTelefone(formatPhone(t))}
              keyboardType="numeric"
              placeholder="(11) 99999-9999"
              placeholderTextColor={colors.textTertiary}
              testID="modal-cliente-tel"
            />

            <TouchableOpacity
              style={[styles.saveBtn, saving && { opacity: 0.6 }]}
              disabled={saving}
              onPress={saveClient}
              testID="modal-cliente-salvar"
            >
              <Text style={styles.saveBtnText}>
                {editingId ? "Salvar alterações" : "Salvar"}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    padding: space.lg,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  title: { color: colors.textPrimary, fontSize: 28, fontWeight: "700", letterSpacing: -0.5 },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: 4 },
  addFab: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.md,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(16,185,129,0.12)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(16,185,129,0.25)",
  },
  avatarText: { color: colors.primary, fontSize: 16, fontWeight: "700" },
  iconAction: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: colors.bg,
  },
  cardName: { color: colors.textPrimary, fontSize: 15, fontWeight: "600" },
  cardMeta: { color: colors.textTertiary, fontSize: 12, fontFamily: "monospace", marginTop: 2 },
  cardHint: { color: colors.primary, fontSize: 11, marginTop: 3 },
  empty: { alignItems: "center", marginTop: 80, gap: 8 },
  emptyText: { color: colors.textSecondary, fontSize: 14, fontWeight: "600", marginTop: 8 },
  emptyHint: { color: colors.textTertiary, fontSize: 12 },
  modalBg: { flex: 1, justifyContent: "flex-end" },
  modalBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.6)" },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: space.xl,
    paddingBottom: space.xxl,
  },
  dragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: "center",
    marginBottom: space.lg,
  },
  modalTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: "700", marginBottom: space.lg },
  importBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderColor: "rgba(16,185,129,0.4)",
    borderWidth: 1,
    borderStyle: "dashed",
    backgroundColor: "rgba(16,185,129,0.06)",
    marginBottom: space.lg,
  },
  importBtnText: { color: colors.primary, fontSize: 13, fontWeight: "700" },
  fieldLabel: { color: colors.textSecondary, fontSize: 12, marginBottom: 6, marginTop: 8 },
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
  saveBtn: {
    marginTop: space.lg,
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: "center",
  },
  saveBtnText: { color: "#0a0a0a", fontWeight: "700", fontSize: 15 },
});
