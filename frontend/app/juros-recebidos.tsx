import { useCallback, useMemo, useState } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, ScrollView, TextInput } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/src/lib/api";
import { colors, radius, space } from "@/src/lib/theme";
import { formatBRL, isoToBrDate } from "@/src/lib/format";
import { sharePdf } from "@/src/lib/pdfShare";

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const nomeMes = (ym: string) => {
  const [y, m] = ym.split("-");
  return `${MESES[parseInt(m, 10) - 1]} / ${y}`;
};
const mesAtual = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const shiftMes = (ym: string, k: number) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + k, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const esc = (t: string) => String(t ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c] as string);

type Item = { data: string; nome: string; detalhe: string; valor: number };
type Linha = { key: string; titulo?: string; item?: Item; subtotal?: number };

function htmlExtrato(titulo: string, subtitulo: string, total: number, grupos: { titulo: string; itens: Item[] }[], resumo?: [string, number][]) {
  const linhas = (its: Item[]) =>
    its.map((i) => `<tr><td>${isoToBrDate(i.data)}</td><td>${esc(i.nome)}</td><td>${esc(i.detalhe)}</td><td class="v">${formatBRL(i.valor)}</td></tr>`).join("");
  const blocos = grupos
    .map(
      (g) => `<h3>${esc(g.titulo)} <span>${formatBRL(g.itens.reduce((a, i) => a + i.valor, 0))}</span></h3>
      <table><tr><th>Data</th><th>Cliente</th><th>Origem</th><th class="v">Juros</th></tr>${linhas(g.itens)}</table>`,
    )
    .join("");
  const res = resumo && resumo.length > 1
    ? `<h3>Por cliente</h3><table>${resumo.map(([n, v]) => `<tr><td>${esc(n)}</td><td class="v">${formatBRL(v)}</td></tr>`).join("")}</table>`
    : "";
  return `<html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width"/>
  <style>body{font-family:Arial,sans-serif;padding:24px;color:#111}h1{margin:0;font-size:22px}h2{margin:4px 0 16px;font-size:15px;color:#555;font-weight:normal}
  .tot{border:2px solid #0a7d4f;border-radius:8px;padding:12px;margin-bottom:16px}.tot b{font-size:22px;color:#0a7d4f}
  h3{font-size:15px;margin:18px 0 6px;display:flex;justify-content:space-between}h3 span{color:#0a7d4f}
  table{width:100%;border-collapse:collapse;font-size:12px}th,td{border-bottom:1px solid #ddd;padding:6px;text-align:left}.v{text-align:right;white-space:nowrap}
  .rod{margin-top:24px;font-size:10px;color:#888}</style></head><body>
  <h1>${esc(titulo)}</h1><h2>${esc(subtitulo)}</h2>
  <div class="tot">Total de juros recebidos<br/><b>${formatBRL(total)}</b></div>
  ${res}${blocos || "<p>Nenhum juros recebido.</p>"}
  <div class="rod">Gerado em ${new Date().toLocaleString("pt-BR")} · GR</div></body></html>`;
}

// Extrato de JUROS RECEBIDOS: por mês ou por cliente (mês a mês), com PDF
export default function JurosRecebidos() {
  const router = useRouter();
  const [meses, setMeses] = useState<Record<string, Item[]> | null>(null);
  const [mes, setMes] = useState(mesAtual());
  const [modo, setModo] = useState<"mes" | "cliente">("mes");
  const [cliente, setCliente] = useState<string | null>(null);
  const [busca, setBusca] = useState("");

  useFocusEffect(
    useCallback(() => {
      api
        .resumoMensal()
        .then((d: any) => {
          const m: Record<string, Item[]> = {};
          for (const r of d?.meses || []) m[r.mes] = r.itens_juros || [];
          setMeses(m);
        })
        .catch(() => setMeses({}));
    }, []),
  );

  const itens = useMemo(() => [...(meses?.[mes] || [])].sort((a, b) => b.data.localeCompare(a.data)), [meses, mes]);
  const total = itens.reduce((a, i) => a + i.valor, 0);
  const porCliente = useMemo(() => {
    const acc = new Map<string, number>();
    for (const i of itens) acc.set(i.nome, (acc.get(i.nome) || 0) + i.valor);
    return Array.from(acc.entries()).sort((a, b) => b[1] - a[1]);
  }, [itens]);

  // Todos os clientes com total geral de juros pagos
  const clientes = useMemo(() => {
    const acc = new Map<string, number>();
    for (const its of Object.values(meses || {})) for (const i of its) acc.set(i.nome, (acc.get(i.nome) || 0) + i.valor);
    return Array.from(acc.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [meses]);
  const clientesFiltrados = clientes.filter(([n]) => n.toLowerCase().includes(busca.trim().toLowerCase()));

  // Meses do cliente escolhido (mais recente primeiro)
  const gruposCliente = useMemo(() => {
    if (!cliente || !meses) return [];
    return Object.keys(meses)
      .sort((a, b) => b.localeCompare(a))
      .map((ym) => ({ ym, itens: meses[ym].filter((i) => i.nome === cliente).sort((a, b) => b.data.localeCompare(a.data)) }))
      .filter((g) => g.itens.length > 0);
  }, [cliente, meses]);
  const totalCliente = gruposCliente.reduce((a, g) => a + g.itens.reduce((x, i) => x + i.valor, 0), 0);

  const linhasCliente: Linha[] = useMemo(() => {
    const out: Linha[] = [];
    for (const g of gruposCliente) {
      out.push({ key: `h-${g.ym}`, titulo: nomeMes(g.ym), subtotal: g.itens.reduce((a, i) => a + i.valor, 0) });
      g.itens.forEach((i, k) => out.push({ key: `${g.ym}-${k}`, item: i }));
    }
    return out;
  }, [gruposCliente]);

  const gerarPdf = () => {
    if (modo === "mes") {
      sharePdf(htmlExtrato("Extrato de juros recebidos", nomeMes(mes), total, [{ titulo: nomeMes(mes), itens }], porCliente), `Juros ${nomeMes(mes)}`);
    } else if (cliente) {
      sharePdf(
        htmlExtrato("Extrato de juros recebidos", `Cliente: ${cliente}`, totalCliente, gruposCliente.map((g) => ({ titulo: nomeMes(g.ym), itens: g.itens }))),
        `Juros ${cliente}`,
      );
    }
  };
  const podePdf = modo === "mes" ? itens.length > 0 : !!cliente && gruposCliente.length > 0;

  const renderItem = (item: Item, mostrarNome: boolean) => (
    <View style={s.card} testID="extrato-item">
      <View style={s.row}>
        <Text style={s.nome} numberOfLines={1}>{mostrarNome ? item.nome : item.detalhe}</Text>
        <Text style={s.valor}>{formatBRL(item.valor)}</Text>
      </View>
      <Text style={s.meta}>{isoToBrDate(item.data)}{mostrarNome ? ` · ${item.detalhe}` : ""}</Text>
    </View>
  );

  return (
    <SafeAreaView style={s.container} edges={["top"]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => (modo === "cliente" && cliente ? setCliente(null) : router.canGoBack() ? router.back() : router.replace("/"))} style={s.iconBtn} testID="back-btn">
          <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={s.title}>Extrato de juros</Text>
        {podePdf && (
          <TouchableOpacity onPress={gerarPdf} style={s.pdfBtn} testID="extrato-pdf">
            <Ionicons name="document-text-outline" size={18} color={colors.primary} />
            <Text style={s.pdfTxt}>PDF</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={s.tabs}>
        {(["mes", "cliente"] as const).map((m) => (
          <TouchableOpacity key={m} style={[s.tab, modo === m && s.tabOn]} onPress={() => setModo(m)} testID={`modo-${m}`}>
            <Text style={[s.tabTxt, modo === m && s.tabTxtOn]}>{m === "mes" ? "Por mês" : "Por cliente"}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {!meses ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : modo === "mes" ? (
        <>
          <View style={s.mesNav}>
            <TouchableOpacity style={s.iconBtn} onPress={() => setMes(shiftMes(mes, -1))} testID="mes-anterior">
              <Ionicons name="chevron-back" size={22} color={colors.primary} />
            </TouchableOpacity>
            <Text style={s.mesNome} testID="mes-nome">{nomeMes(mes)}</Text>
            <TouchableOpacity style={s.iconBtn} onPress={() => setMes(shiftMes(mes, 1))} testID="mes-proximo">
              <Ionicons name="chevron-forward" size={22} color={colors.primary} />
            </TouchableOpacity>
          </View>
          <FlatList
            data={itens}
            keyExtractor={(_, i) => String(i)}
            contentContainerStyle={{ padding: space.lg, paddingBottom: 80, gap: space.sm }}
            ListHeaderComponent={
              <View style={{ gap: space.sm, marginBottom: space.sm }}>
                <View style={s.totalBox}>
                  <Text style={s.lbl}>Total recebido no mês · {itens.length} lançamento(s)</Text>
                  <Text style={s.totalVal} testID="extrato-total">{formatBRL(total)}</Text>
                </View>
                {porCliente.length > 1 && (
                  <View style={s.card}>
                    <Text style={s.lbl}>Por cliente</Text>
                    {porCliente.map(([nome, v]) => (
                      <TouchableOpacity key={nome} style={[s.row, { minHeight: 44 }]} testID="resumo-cliente" onPress={() => { setModo("cliente"); setCliente(nome); }}>
                        <Text style={s.nome} numberOfLines={1}>{nome}</Text>
                        <Text style={s.valor}>{formatBRL(v)}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
                {itens.length > 0 && <Text style={s.lbl}>Lançamentos</Text>}
              </View>
            }
            ListEmptyComponent={<Text style={s.empty}>Nenhum juros recebido neste mês</Text>}
            renderItem={({ item }) => renderItem(item, true)}
          />
        </>
      ) : !cliente ? (
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 80, gap: space.sm }} keyboardShouldPersistTaps="handled">
          <TextInput
            style={s.busca}
            placeholder="Buscar cliente"
            placeholderTextColor={colors.textTertiary}
            value={busca}
            onChangeText={setBusca}
            testID="busca-cliente"
          />
          {clientesFiltrados.length === 0 && <Text style={s.empty}>Nenhum cliente com juros recebidos</Text>}
          {clientesFiltrados.map(([nome, v]) => (
            <TouchableOpacity key={nome} style={[s.card, s.row]} onPress={() => setCliente(nome)} testID="cliente-item">
              <Text style={s.nome} numberOfLines={1}>{nome}</Text>
              <Text style={s.valor}>{formatBRL(v)}</Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </TouchableOpacity>
          ))}
        </ScrollView>
      ) : (
        <FlatList
          data={linhasCliente}
          keyExtractor={(l) => l.key}
          contentContainerStyle={{ padding: space.lg, paddingBottom: 80, gap: space.sm }}
          ListHeaderComponent={
            <View style={s.totalBox}>
              <Text style={s.lbl}>{cliente} · total de juros pagos</Text>
              <Text style={s.totalVal} testID="cliente-total">{formatBRL(totalCliente)}</Text>
              <TouchableOpacity onPress={() => setCliente(null)} style={{ marginTop: 6, minHeight: 44, justifyContent: "center" }} testID="trocar-cliente">
                <Text style={s.trocar}>Trocar cliente</Text>
              </TouchableOpacity>
            </View>
          }
          ListEmptyComponent={<Text style={s.empty}>Nenhum juros recebido deste cliente</Text>}
          renderItem={({ item: l }) =>
            l.item ? (
              renderItem(l.item, false)
            ) : (
              <View style={[s.row, { marginTop: space.sm }]} testID="cliente-mes">
                <Text style={s.mesTit}>{l.titulo}</Text>
                <Text style={s.valor}>{formatBRL(l.subtotal || 0)}</Text>
              </View>
            )
          }
        />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  title: { color: colors.textPrimary, fontSize: 20, fontWeight: "800", flex: 1 },
  pdfBtn: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.primary },
  pdfTxt: { color: colors.primary, fontWeight: "700" },
  tabs: { flexDirection: "row", marginHorizontal: space.lg, marginBottom: space.sm, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 4 },
  tab: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.md },
  tabOn: { backgroundColor: colors.primary },
  tabTxt: { color: colors.textSecondary, fontWeight: "700" },
  tabTxtOn: { color: colors.bg },
  mesNav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginHorizontal: space.lg, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
  mesNome: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  mesTit: { color: colors.textPrimary, fontSize: 15, fontWeight: "800", flex: 1 },
  totalBox: { backgroundColor: colors.surface, borderColor: colors.primary, borderWidth: 1, borderRadius: radius.lg, padding: space.lg, marginBottom: space.sm },
  totalVal: { color: colors.primary, fontFamily: "monospace", fontSize: 24, fontWeight: "800", marginTop: 4 },
  trocar: { color: colors.primary, fontWeight: "700" },
  lbl: { color: colors.textTertiary, fontSize: 11, letterSpacing: 1, textTransform: "uppercase" },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: space.md, gap: 6 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm },
  nome: { color: colors.textPrimary, fontSize: 15, fontWeight: "700", flex: 1 },
  valor: { color: colors.primary, fontFamily: "monospace", fontSize: 14, fontWeight: "700" },
  meta: { color: colors.textTertiary, fontSize: 12 },
  busca: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, paddingHorizontal: space.md, minHeight: 48, color: colors.textPrimary },
  empty: { color: colors.textTertiary, textAlign: "center", marginTop: 40 },
});
