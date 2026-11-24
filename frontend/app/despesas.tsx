import { useCallback, useMemo, useState } from "react";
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

import {
  brDateToISO,
  formatBRL,
  formatCurrencyInput,
  formatDateInput,
  isoToBrDate,
  parseBRL,
  todayISO,
} from "@/src/lib/format";
import { colors, radius, space } from "@/src/lib/theme";

import { getAuthToken } from "@/src/lib/api";

// Folhas com campos: sobem junto com o teclado.
const kbBehavior = Platform.OS === "ios" ? "padding" : "height";
const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;
const authH = (): Record<string, string> => {
  const t = getAuthToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
};

type Mov = {
  id: string;
  tipo: "despesa" | "retirada" | "aporte";
  valor: number;
  descricao: string;
  data: string;
  vencimento?: string | null;
  pago?: boolean;
  data_pagamento?: string | null;
  serie_id?: string | null;
  serie_tipo?: "fixo" | "parcelado" | null;
  created_at: string;
};

const mesesPt = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

// Detects "X/N" pattern in description (parcelado expense)
const parseParcela = (
  desc: string,
): { idx: number; total: number } | null => {
  const m = (desc || "").match(/(\d+)\/(\d+)\s*$/);
  if (!m) return null;
  return { idx: parseInt(m[1], 10), total: parseInt(m[2], 10) };
};

export default function DespesasScreen() {
  const router = useRouter();
  const [list, setList] = useState<Mov[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  const [valor, setValor] = useState("");
  const [desc, setDesc] = useState("");
  const [venc, setVenc] = useState(isoToBrDate(todayISO()));
  const [pago, setPago] = useState(false);
  const [saving, setSaving] = useState(false);
  const [repete, setRepete] = useState(false);
  const [repTipo, setRepTipo] = useState<"fixo" | "parcelado">("fixo");
  const [qtdParcelas, setQtdParcelas] = useState("12");

  const [editing, setEditing] = useState<Mov | null>(null);
  const [editValor, setEditValor] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDel, setConfirmDel] = useState<Mov | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Mês selecionado (navegador): formato YYYY-MM
  const [mesSel, setMesSel] = useState(() => todayISO().slice(0, 7));
  const mesLabel = (() => {
    const [y, m] = mesSel.split("-");
    return `${mesesPt[parseInt(m, 10) - 1]} / ${y}`;
  })();
  const navegarMes = (delta: number) => {
    const [y, m] = mesSel.split("-").map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setMesSel(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
    );
  };

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${BASE}/api/movimentos`, { headers: authH() });
      const data = (await r.json()) as Mov[];
      setList(data.filter((m) => m.tipo === "despesa"));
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

  const onSave = async () => {
    const v = parseBRL(valor);
    if (!v) {
      Alert.alert("Atenção", "Informe um valor.");
      return;
    }
    const vencISO = brDateToISO(venc);
    setSaving(true);
    try {
      await fetch(`${BASE}/api/movimentos`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authH() },
        body: JSON.stringify({
          tipo: "despesa",
          valor: v,
          descricao: desc,
          vencimento: vencISO,
          data: pago ? todayISO() : vencISO,
          pago,
          repete: repete ? repTipo : null,
          qtd_parcelas: repete
            ? Math.max(1, parseInt(qtdParcelas || "1", 10))
            : null,
        }),
      });
      setValor("");
      setDesc("");
      setVenc(isoToBrDate(todayISO()));
      setPago(false);
      setRepete(false);
      setRepTipo("fixo");
      setQtdParcelas("12");
      setShowAdd(false);
      await load();
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally {
      setSaving(false);
    }
  };

  const salvarEdicao = async () => {
    if (!editing) return;
    const v = parseBRL(editValor);
    if (!v || v <= 0) {
      Alert.alert("Atenção", "Informe um valor maior que zero.");
      return;
    }
    setSavingEdit(true);
    try {
      const res = await fetch(`${BASE}/api/movimentos/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authH() },
        body: JSON.stringify({ valor: v }),
      });
      if (!res.ok) throw new Error("Falha ao salvar");
      setEditing(null);
      setEditValor("");
      await load();
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally {
      setSavingEdit(false);
    }
  };

  const togglePago = async (m: Mov) => {
    try {
      const url = m.pago
        ? `${BASE}/api/movimentos/${m.id}/desfazer-pagamento`
        : `${BASE}/api/movimentos/${m.id}/pagar`;
      await fetch(url, { method: "POST", headers: authH() });
      await load();
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    }
  };

  const doDelete = async (m: Mov, escopo?: "futuras") => {
    setDeleting(true);
    try {
      const qs = escopo ? `?escopo=${escopo}` : "";
      await fetch(`${BASE}/api/movimentos/${m.id}${qs}`, {
        method: "DELETE",
        headers: authH(),
      });
      setConfirmDel(null);
      await load();
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha");
    } finally {
      setDeleting(false);
    }
  };

  const remove = (m: Mov) => {
    // Sempre abre o modal customizado (Alert.alert com 3 botões não funciona bem na web)
    setConfirmDel(m);
  };

  // Lista filtrada pelo mês selecionado (mostra só despesas com vencimento naquele mês)
  const itensDoMes = useMemo(() => {
    return list
      .filter((m) => (m.vencimento || m.data).slice(0, 7) === mesSel)
      .sort((a, b) => {
        if (a.pago !== b.pago) return a.pago ? 1 : -1;
        return (a.vencimento || a.data).localeCompare(b.vencimento || b.data);
      });
  }, [list, mesSel]);

  // Atrasadas de meses anteriores (não pagas, vencimento < mesSel)
  const atrasadasAnteriores = useMemo(() => {
    const hoje = todayISO();
    return list.filter((m) => {
      const v = m.vencimento || m.data;
      return !m.pago && v.slice(0, 7) < mesSel && v < hoje;
    });
  }, [list, mesSel]);

  const subtotalAPagar = itensDoMes
    .filter((i) => !i.pago)
    .reduce((s, i) => s + i.valor, 0);
  const subtotalPago = itensDoMes
    .filter((i) => i.pago)
    .reduce((s, i) => s + i.valor, 0);

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>Despesas</Text>
        <TouchableOpacity
          onPress={() => setShowAdd(true)}
          style={styles.iconBtn}
          testID="add-despesa"
        >
          <Ionicons name="add-circle" size={26} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {/* Resumo geral REMOVIDO — só fica o navegador de mês */}

      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <>
          {/* Navegador de mês + subtotal */}
          <View style={styles.monthNav}>
            <TouchableOpacity
              onPress={() => navegarMes(-1)}
              style={styles.monthArrow}
              testID="mes-prev"
            >
              <Ionicons
                name="chevron-back"
                size={22}
                color={colors.textPrimary}
              />
            </TouchableOpacity>
            <View style={{ flex: 1, alignItems: "center" }}>
              <Text style={styles.monthLabel}>{mesLabel}</Text>
              {(subtotalAPagar > 0 || subtotalPago > 0) && (
                <View style={styles.monthSubRow}>
                  {subtotalAPagar > 0 && (
                    <Text
                      style={[styles.monthSub, { color: colors.warning }]}
                    >
                      A pagar: {formatBRL(subtotalAPagar)}
                    </Text>
                  )}
                  {subtotalAPagar > 0 && subtotalPago > 0 && (
                    <Text style={[styles.monthSub, { color: colors.textTertiary }]}>·</Text>
                  )}
                  {subtotalPago > 0 && (
                    <Text
                      style={[styles.monthSub, { color: colors.primary }]}
                    >
                      Pagas: {formatBRL(subtotalPago)}
                    </Text>
                  )}
                </View>
              )}
            </View>
            <TouchableOpacity
              onPress={() => navegarMes(1)}
              style={styles.monthArrow}
              testID="mes-next"
            >
              <Ionicons
                name="chevron-forward"
                size={22}
                color={colors.textPrimary}
              />
            </TouchableOpacity>
          </View>

          {atrasadasAnteriores.length > 0 && (
            <View style={styles.atrasoBanner}>
              <Ionicons name="warning" size={14} color={colors.danger} />
              <Text style={styles.atrasoText}>
                Existem {atrasadasAnteriores.length} parcela(s) em atraso de
                meses anteriores
              </Text>
            </View>
          )}

          <FlatList
            data={itensDoMes}
            keyExtractor={(it) => it.id}
            contentContainerStyle={{
              paddingHorizontal: space.lg,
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
                  name="receipt-outline"
                  size={48}
                  color={colors.textTertiary}
                />
                <Text style={styles.emptyText}>Nenhuma despesa neste mês</Text>
                <Text style={styles.emptyHint}>
                  Toque em + para cadastrar
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const venc = item.vencimento || item.data;
              const hoje = new Date();
              hoje.setHours(0, 0, 0, 0);
              const vencD = new Date(`${venc}T00:00:00`);
              const dias = Math.round(
                (vencD.getTime() - hoje.getTime()) / 86400000,
              );
              const vencido = !item.pago && dias < 0;
              const venceHoje = !item.pago && dias === 0;
              const parc = parseParcela(item.descricao);
              return (
                <View
                  style={[
                    styles.card,
                    item.pago && {
                      opacity: 0.75,
                      borderColor: "rgba(16,185,129,0.4)",
                    },
                    vencido && styles.cardVencido,
                    venceHoje && styles.cardHoje,
                  ]}
                  testID={venceHoje ? `desp-hoje-${item.id}` : undefined}
                >
                  <View style={{ flex: 1 }}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        marginBottom: 2,
                        flexWrap: "wrap",
                      }}
                    >
                      {item.pago && (
                        <View style={styles.pagoBadge}>
                          <Ionicons
                            name="checkmark-circle"
                            size={11}
                            color={colors.primary}
                          />
                          <Text style={styles.pagoBadgeText}>PAGO</Text>
                        </View>
                      )}
                      {vencido && (
                        <View style={styles.vencidoBadge}>
                          <Ionicons
                            name="alert-circle"
                            size={11}
                            color="#fff"
                          />
                          <Text style={styles.vencidoBadgeText}>
                            ATRASADA
                          </Text>
                        </View>
                      )}
                      {venceHoje && (
                        <View style={styles.hojeBadge}>
                          <Ionicons name="time" size={11} color="#000" />
                          <Text style={styles.hojeBadgeText}>VENCE HOJE</Text>
                        </View>
                      )}
                      {parc && (
                        <View style={styles.parcBadge}>
                          <Ionicons
                            name="repeat"
                            size={10}
                            color={colors.warning}
                          />
                          <Text style={styles.parcBadgeText}>
                            {parc.idx}/{parc.total}
                          </Text>
                        </View>
                      )}
                      <Text
                        style={[
                          styles.cardDesc,
                          item.pago && { textDecorationLine: "line-through" },
                        ]}
                        numberOfLines={1}
                      >
                        {item.descricao || "(sem descrição)"}
                      </Text>
                    </View>
                    <Text style={styles.cardMeta}>
                      Venc {isoToBrDate(venc)}
                      {!item.pago && (
                        <Text
                          style={{
                            color: vencido
                              ? colors.danger
                              : venceHoje
                                ? colors.yellow
                                : colors.textTertiary,
                            fontWeight: vencido || venceHoje ? "700" : "400",
                          }}
                        >
                          {" · "}
                          {vencido
                            ? `Vencida há ${-dias}d`
                            : dias === 0
                              ? "Vence hoje"
                              : `Vence em ${dias}d`}
                        </Text>
                      )}
                      {item.pago && item.data_pagamento && (
                        <Text style={{ color: colors.primary }}>
                          {" · Pago em "}
                          {isoToBrDate(item.data_pagamento)}
                        </Text>
                      )}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <TouchableOpacity
                      onPress={() => {
                        setEditing(item);
                        setEditValor(
                          (item.valor || 0).toFixed(2).replace(".", ","),
                        );
                      }}
                      testID={`editar-${item.id}`}
                    >
                      <Text
                        style={[
                          styles.cardValor,
                          {
                            color: item.pago
                              ? colors.textTertiary
                              : item.valor === 0
                                ? colors.primary
                                : vencido
                                  ? colors.danger
                                  : venceHoje
                                    ? colors.yellow
                                    : colors.warning,
                          },
                        ]}
                      >
                        {item.valor === 0 && !item.pago
                          ? "✏ Definir"
                          : formatBRL(item.valor)}
                      </Text>
                    </TouchableOpacity>
                    <View
                      style={{ flexDirection: "row", gap: 6, marginTop: 6 }}
                    >
                      <TouchableOpacity
                        style={[
                          styles.actionBtn,
                          {
                            backgroundColor: item.pago
                              ? colors.surfaceElevated
                              : colors.primary,
                          },
                        ]}
                        onPress={() => togglePago(item)}
                        testID={`pagar-${item.id}`}
                      >
                        <Ionicons
                          name={item.pago ? "refresh" : "checkmark-circle"}
                          size={16}
                          color={item.pago ? colors.textPrimary : "#0a0a0a"}
                        />
                        <Text
                          style={[
                            styles.actionText,
                            {
                              color: item.pago
                                ? colors.textPrimary
                                : "#0a0a0a",
                            },
                          ]}
                        >
                          {item.pago ? "Desfazer" : "Pago"}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => remove(item)}
                        style={styles.apagarBtn}
                        testID={`apagar-${item.id}`}
                      >
                        <Ionicons name="trash" size={16} color="#fff" />
                        <Text style={styles.apagarText}>Apagar</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              );
            }}
          />
        </>
      )}

      {/* Modal: nova despesa */}
      <Modal
        visible={showAdd}
        animationType="slide"
        transparent
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setShowAdd(false)}
      >
        <KbAvoid behavior={kbBehavior} keyboardVerticalOffset={16} style={{ flex: 1, justifyContent: "flex-end" }}>
          <TouchableOpacity
            style={{
              ...StyleSheet.absoluteFillObject,
              backgroundColor: "rgba(0,0,0,0.6)",
            }}
            onPress={() => setShowAdd(false)}
          />
          <SheetScroll
            style={[styles.sheet, { maxHeight: "90%", flexGrow: 0 }]}
            contentContainerStyle={{ padding: space.xl, paddingBottom: space.xxl }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            testID="desp-add-sheet"
          >
            <View style={styles.drag} />
            <Text style={styles.sheetTitle}>Nova despesa</Text>

            <Text style={styles.fieldLabel}>Valor</Text>
            <View style={{ position: "relative", justifyContent: "center" }}>
              <Text style={styles.prefix}>R$</Text>
              <TextInput
                style={[styles.input, { paddingLeft: 36 }]}
                value={valor}
                onChangeText={(t) => setValor(formatCurrencyInput(t))}
                keyboardType="numeric"
                placeholder="0,00"
                placeholderTextColor={colors.textTertiary}
                testID="desp-valor"
              />
            </View>

            <Text style={styles.fieldLabel}>Descrição</Text>
            <TextInput
              style={styles.input}
              value={desc}
              onChangeText={setDesc}
              placeholder="ex: aluguel, água, luz..."
              placeholderTextColor={colors.textTertiary}
              testID="desp-desc"
            />

            <Text style={styles.fieldLabel}>Data de vencimento</Text>
            <TextInput
              style={styles.input}
              value={venc}
              onChangeText={(t) => setVenc(formatDateInput(t))}
              keyboardType="numeric"
              placeholder="DD/MM/AAAA"
              placeholderTextColor={colors.textTertiary}
              testID="desp-venc"
            />

            <TouchableOpacity
              style={[
                styles.checkRow,
                pago && {
                  borderColor: colors.primary,
                  backgroundColor: "rgba(16,185,129,0.08)",
                },
              ]}
              onPress={() => setPago((v) => !v)}
              testID="desp-pago"
            >
              <Ionicons
                name={pago ? "checkbox" : "square-outline"}
                size={22}
                color={pago ? colors.primary : colors.textTertiary}
              />
              <Text
                style={[styles.checkText, pago && { color: colors.primary }]}
              >
                Já está paga (subtrair do saldo agora)
              </Text>
            </TouchableOpacity>

            {/* Repetir: fixo ou parcelado */}
            <TouchableOpacity
              style={[
                styles.checkRow,
                repete && {
                  borderColor: colors.warning,
                  backgroundColor: "rgba(245,158,11,0.08)",
                },
              ]}
              onPress={() => setRepete((v) => !v)}
              testID="desp-repete"
            >
              <Ionicons
                name={repete ? "checkbox" : "square-outline"}
                size={22}
                color={repete ? colors.warning : colors.textTertiary}
              />
              <Text
                style={[styles.checkText, repete && { color: colors.warning }]}
              >
                Repetir nos próximos meses
              </Text>
            </TouchableOpacity>

            {repete && (
              <View style={{ gap: 8, marginTop: 4 }}>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TouchableOpacity
                    style={[
                      styles.repBtn,
                      repTipo === "fixo" && styles.repBtnActive,
                    ]}
                    onPress={() => setRepTipo("fixo")}
                  >
                    <Text
                      style={[
                        styles.repText,
                        repTipo === "fixo" && { color: colors.primary },
                      ]}
                    >
                      Fixo (mensal)
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.repBtn,
                      repTipo === "parcelado" && styles.repBtnActive,
                    ]}
                    onPress={() => setRepTipo("parcelado")}
                  >
                    <Text
                      style={[
                        styles.repText,
                        repTipo === "parcelado" && { color: colors.primary },
                      ]}
                    >
                      Parcelado
                    </Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.repHint}>
                  {repTipo === "fixo"
                    ? "Cria N despesas mensais (o valor da 1ª já é definido; as próximas você ajusta no mês)."
                    : "Cria N parcelas com o MESMO valor (ex.: TV em 6x)."}
                </Text>
                <TextInput
                  style={styles.input}
                  value={qtdParcelas}
                  onChangeText={(t) => setQtdParcelas(t.replace(/\D/g, ""))}
                  keyboardType="numeric"
                  placeholder={
                    repTipo === "fixo"
                      ? "Quantos meses (ex: 12)"
                      : "Qtd. parcelas (ex: 6)"
                  }
                  placeholderTextColor={colors.textTertiary}
                  testID="desp-qtd-parcelas"
                />
              </View>
            )}

            <TouchableOpacity
              style={[styles.saveBtn, saving && { opacity: 0.6 }]}
              disabled={saving}
              onPress={onSave}
              testID="desp-salvar"
            >
              {saving ? (
                <ActivityIndicator color="#0a0a0a" />
              ) : (
                <Text style={styles.saveBtnText}>Salvar</Text>
              )}
            </TouchableOpacity>
          </SheetScroll>
        </KbAvoid>
      </Modal>

      {/* Modal: editar valor */}
      <Modal
        visible={!!editing}
        animationType="slide"
        transparent
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setEditing(null)}
      >
        <KbAvoid behavior={kbBehavior} keyboardVerticalOffset={16} style={{ flex: 1, justifyContent: "flex-end" }}>
          <TouchableOpacity
            style={{
              ...StyleSheet.absoluteFillObject,
              backgroundColor: "rgba(0,0,0,0.6)",
            }}
            onPress={() => setEditing(null)}
          />
          <SheetScroll
            style={{ flexGrow: 0, maxHeight: "90%" }}
            contentContainerStyle={styles.sheet}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            testID="desp-edit-sheet"
          >
            <View style={styles.drag} />
            <Text style={styles.sheetTitle}>Editar valor</Text>
            <Text style={[styles.fieldLabel, { marginTop: 0 }]}>
              {editing?.descricao || "(sem descrição)"}
            </Text>

            <Text style={styles.fieldLabel}>Novo valor</Text>
            <View style={{ position: "relative", justifyContent: "center" }}>
              <Text style={styles.prefix}>R$</Text>
              <TextInput
                style={[styles.input, { paddingLeft: 36 }]}
                value={editValor}
                onChangeText={(t) => setEditValor(formatCurrencyInput(t))}
                keyboardType="numeric"
                placeholder="0,00"
                placeholderTextColor={colors.textTertiary}
                testID="edit-valor"
                autoFocus
              />
            </View>

            <TouchableOpacity
              style={[styles.saveBtn, savingEdit && { opacity: 0.6 }]}
              disabled={savingEdit}
              onPress={salvarEdicao}
              testID="edit-salvar"
            >
              {savingEdit ? (
                <ActivityIndicator color="#0a0a0a" />
              ) : (
                <Text style={styles.saveBtnText}>Salvar</Text>
              )}
            </TouchableOpacity>
          </SheetScroll>
        </KbAvoid>
      </Modal>
      {/* Modal: confirmar exclusão (com suporte a séries) */}
      <Modal
        visible={!!confirmDel}
        animationType="fade"
        transparent
        onRequestClose={() => setConfirmDel(null)}
      >
        <View style={styles.confirmOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            onPress={() => !deleting && setConfirmDel(null)}
            activeOpacity={1}
          />
          <View style={styles.confirmBox}>
            <View
              style={[
                styles.confirmIconWrap,
                { backgroundColor: "rgba(239,68,68,0.15)" },
              ]}
            >
              <Ionicons name="trash" size={22} color={colors.danger} />
            </View>
            <Text style={styles.confirmTitle}>
              {confirmDel?.serie_id
                ? confirmDel.serie_tipo === "parcelado"
                  ? "Apagar parcela?"
                  : "Apagar despesa fixa?"
                : "Excluir despesa?"}
            </Text>
            <Text style={styles.confirmDesc}>
              {confirmDel?.descricao || "(sem descrição)"}
            </Text>
            {confirmDel?.serie_id && (
              <Text style={styles.confirmHint}>
                {confirmDel.serie_tipo === "parcelado"
                  ? "Esta parcela faz parte de uma série parcelada."
                  : "Esta despesa se repete nos próximos meses."}
              </Text>
            )}

            <View style={{ height: space.md }} />

            {confirmDel?.serie_id ? (
              <>
                <TouchableOpacity
                  style={[styles.confirmBtn, styles.confirmBtnOutline]}
                  disabled={deleting}
                  onPress={() => confirmDel && doDelete(confirmDel)}
                  testID="del-so-esta"
                >
                  <Ionicons
                    name="remove-circle-outline"
                    size={18}
                    color={colors.textPrimary}
                  />
                  <Text style={styles.confirmBtnText}>Apagar só esta</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.confirmBtn, styles.confirmBtnDanger]}
                  disabled={deleting}
                  onPress={() => confirmDel && doDelete(confirmDel, "futuras")}
                  testID="del-futuras"
                >
                  {deleting ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="trash" size={18} color="#fff" />
                      <Text
                        style={[
                          styles.confirmBtnText,
                          { color: "#fff" },
                        ]}
                      >
                        Apagar esta + futuras
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity
                style={[styles.confirmBtn, styles.confirmBtnDanger]}
                disabled={deleting}
                onPress={() => confirmDel && doDelete(confirmDel)}
                testID="del-confirm"
              >
                {deleting ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Ionicons name="trash" size={18} color="#fff" />
                    <Text
                      style={[styles.confirmBtnText, { color: "#fff" }]}
                    >
                      Excluir
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.confirmBtn, styles.confirmBtnGhost]}
              disabled={deleting}
              onPress={() => setConfirmDel(null)}
              testID="del-cancel"
            >
              <Text style={[styles.confirmBtnText, { color: colors.textSecondary }]}>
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
  summary: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: space.lg,
    marginBottom: space.md,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.md,
  },
  summaryLabel: {
    color: colors.textTertiary,
    fontSize: 10,
    letterSpacing: 1,
    fontWeight: "700",
  },
  summaryValue: {
    fontFamily: "monospace",
    fontSize: 18,
    fontWeight: "700",
    marginTop: 4,
  },
  summaryMeta: { color: colors.textTertiary, fontSize: 10, marginTop: 2 },
  card: {
    flexDirection: "row",
    gap: 12,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.md,
  },
  cardVencido: {
    borderColor: "rgba(239,68,68,0.55)",
    backgroundColor: "rgba(239,68,68,0.06)",
  },
  cardHoje: {
    borderColor: colors.yellow,
    borderWidth: 1.5,
    backgroundColor: "rgba(250,204,21,0.10)",
  },
  hojeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    backgroundColor: colors.yellow,
  },
  hojeBadgeText: {
    color: "#000",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  cardDesc: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  cardMeta: { color: colors.textTertiary, fontSize: 11, marginTop: 2 },
  cardValor: { fontFamily: "monospace", fontSize: 14, fontWeight: "700" },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  actionText: { fontSize: 13, fontWeight: "700" },
  apagarBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.danger,
  },
  apagarText: { color: "#fff", fontSize: 13, fontWeight: "700" },
  pagoBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    backgroundColor: "rgba(16,185,129,0.15)",
  },
  pagoBadgeText: {
    color: colors.primary,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  vencidoBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    backgroundColor: colors.danger,
  },
  vencidoBadgeText: {
    color: "#fff",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  parcBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    backgroundColor: "rgba(245,158,11,0.15)",
  },
  parcBadgeText: {
    color: colors.warning,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: space.lg + 4,
    marginTop: space.md,
    marginBottom: space.xs,
  },
  sectionTitle: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.5,
    textTransform: "capitalize",
  },
  sectionSubtotal: { fontSize: 11, fontFamily: "monospace", fontWeight: "700" },
  monthNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: space.lg,
    marginHorizontal: space.lg,
    marginTop: space.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderColor: colors.border,
    borderWidth: 1,
  },
  monthArrow: { padding: 6 },
  monthLabel: {
    color: colors.textPrimary,
    fontSize: 22,
    fontWeight: "800",
    textTransform: "capitalize",
  },
  monthSubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 6,
  },
  monthSub: {
    fontSize: 15,
    fontFamily: "monospace",
    fontWeight: "700",
  },
  atrasoBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(239,68,68,0.10)",
    borderColor: "rgba(239,68,68,0.30)",
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginHorizontal: space.lg,
    marginTop: space.sm,
    borderRadius: radius.md,
  },
  atrasoText: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: "700",
    flex: 1,
  },
  repBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderColor: colors.border,
    borderWidth: 1,
    alignItems: "center",
  },
  repBtnActive: {
    borderColor: colors.primary,
    backgroundColor: "rgba(16,185,129,0.10)",
  },
  repText: { color: colors.textSecondary, fontSize: 13, fontWeight: "700" },
  repHint: {
    color: colors.textTertiary,
    fontSize: 11,
    lineHeight: 15,
    paddingHorizontal: 4,
  },
  empty: { alignItems: "center", marginTop: 60, gap: 6 },
  emptyText: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "700",
    marginTop: 8,
  },
  emptyHint: { color: colors.textTertiary, fontSize: 12 },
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
    marginBottom: space.lg,
  },
  fieldLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    marginBottom: 6,
    marginTop: 10,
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
  prefix: {
    position: "absolute",
    left: 12,
    color: colors.textTertiary,
    fontSize: 14,
    fontWeight: "600",
    zIndex: 1,
  },
  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
    padding: 12,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  checkText: { color: colors.textSecondary, fontSize: 13, flex: 1 },
  saveBtn: {
    marginTop: space.lg,
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: "center",
  },
  saveBtnText: { color: "#0a0a0a", fontWeight: "700", fontSize: 15 },
  // ---- confirm modal ----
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
    alignItems: "stretch",
  },
  confirmIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: space.md,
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
  confirmHint: {
    color: colors.textTertiary,
    fontSize: 12,
    textAlign: "center",
    marginTop: 8,
    lineHeight: 16,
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
  confirmBtnOutline: {
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: "transparent",
  },
  confirmBtnDanger: {
    backgroundColor: colors.danger,
  },
  confirmBtnGhost: {
    backgroundColor: "transparent",
  },
  confirmBtnText: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "700",
  },
});
