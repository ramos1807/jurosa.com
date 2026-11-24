// Iteration 16 harness: emprestimos + consolidated dashboard + offline fetch shim (movimentos/notas).
// Run: node /app/tests/localdb_iter16_emprestimos_shim.js
const fs = require("fs");
const Module = require("module");
const { transform } = require("/app/frontend/node_modules/sucrase");

const store = {};
const AsyncStorage = {
  getItem: async (k) => (k in store ? store[k] : null),
  setItem: async (k, v) => { store[k] = v; },
  removeItem: async (k) => { delete store[k]; },
  multiRemove: async (ks) => ks.forEach((k) => delete store[k]),
};
let localdbExports = null;
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === "@react-native-async-storage/async-storage") return { __esModule: true, default: AsyncStorage };
  if (req === "./localdb" && localdbExports) return localdbExports;
  return origLoad.call(this, req, ...rest);
};
const compile = (file) => {
  const src = fs.readFileSync(file, "utf8");
  const out = transform(src, { transforms: ["typescript", "imports"] }).code;
  const m = new Module(file.replace(/\.ts$/, ".js"));
  m.paths = Module._nodeModulePaths("/app/frontend/src/lib");
  m._compile(out, file.replace(/\.ts$/, ".js"));
  return m.exports;
};
localdbExports = compile("/app/frontend/src/lib/localdb.ts");
const { localdb } = localdbExports;
// fake originalFetch so we can detect fall-through
globalThis.fetch = async (u) => { throw new Error("REAL_NETWORK_FETCH:" + u); };
const { installOfflineFetchShim } = compile("/app/frontend/src/lib/offline-fetch-shim.ts");
installOfflineFetchShim();

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, extra); }
};
const BASE = "https://example.preview.emergentagent.com";

(async () => {
  // ---- Emprestimo create + calc
  const calc = await localdb.calcEmprestimo({ valor_principal: 1000, taxa: 10, periodo_taxa: "mensal", tipo_juros: "simples", prazo_dias: 30 });
  check("calcEmprestimo juros=100", calc.juros_total === 100, JSON.stringify(calc));
  check("calcEmprestimo returns prazo_dias (UI shows 'Juros ( dias)')", calc.prazo_dias === 30, JSON.stringify(calc));
  const e = await localdb.createEmprestimo({ client_name: "TEST_Emp", valor_principal: 1000, taxa: 10, periodo_taxa: "mensal", tipo_juros: "simples", prazo_dias: 30 });
  check("emprestimo valor_total=1100", e.valor_total === 1100, e.valor_total);
  const clients = await localdb.listClients();
  check("typed client name auto-creates Client (cheque flow does)", clients.some((c) => c.nome === "TEST_Emp"), clients.length);

  // ---- Dashboard keys used by (tabs)/index.tsx
  let s = await localdb.dashboard();
  check("dashboard.saldo_disponivel defined (Painel reads it)", typeof s.saldo_disponivel === "number", Object.keys(s).join(","));
  check("dashboard.valor_emprestado_bruto defined (Capital na rua)", typeof s.valor_emprestado_bruto === "number");
  check("dashboard.mov_aporte/mov_retirada/mov_despesa defined", ["mov_aporte", "mov_retirada", "mov_despesa"].every((k) => typeof s[k] === "number"));
  check("valor_a_receber_bruto includes juros (label 'capital + juros') = 1100", s.valor_a_receber_bruto === 1100, s.valor_a_receber_bruto);
  check("saldo_caixa = -1000 after lending 1000", s.saldo_caixa === -1000, s.saldo_caixa);
  check("mes_juros (\"Juros realizados no mês\") = 0 when nothing received", s.mes_juros === 0, s.mes_juros);

  // ---- Shim: movimentos
  let r = await fetch(`${BASE}/api/movimentos`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tipo: "aporte", valor: 500, pago: true }) });
  const ap = await r.json();
  check("shim POST /api/movimentos 200", r.status === 200 && ap.id, JSON.stringify(ap));
  r = await fetch(`${BASE}/api/movimentos`, { method: "POST", body: JSON.stringify({ tipo: "despesa", valor: 200, vencimento: "2030-01-10", data: "2030-01-10", pago: false }) });
  const dsp = await r.json();
  check("criarMovimento persists vencimento", dsp.vencimento === "2030-01-10", JSON.stringify(dsp));
  const paidD = await (await fetch(`${BASE}/api/movimentos`, { method: "POST", body: JSON.stringify({ tipo: "despesa", valor: 1, vencimento: "2030-01-11", data: "2030-01-11", pago: true }) })).json();
  check("criarMovimento persists pago=true (despesa created as paid)", paidD.pago === true, JSON.stringify(paidD));
  await fetch(`${BASE}/api/movimentos/${paidD.id}`, { method: "DELETE" });
  r = await fetch(`${BASE}/api/movimentos`);
  let list = await r.json();
  check("shim GET /api/movimentos lists 2", list.length === 2, list.length);
  r = await fetch(`${BASE}/api/movimentos/${dsp.id}/pagar`, { method: "POST" });
  check("shim pagar 200", r.status === 200);
  list = await (await fetch(`${BASE}/api/movimentos`)).json();
  check("shim pagar sets pago=true", list.find((x) => x.id === dsp.id)?.pago === true);
  s = await localdb.dashboard();
  check("saldo_caixa reflects aporte 500 - despesa 200 - emp 1000 = -700", s.saldo_caixa === -700, s.saldo_caixa);

  // escopo=futuras on a ROOT movimento must not delete unrelated root movimentos
  const a1 = await (await fetch(`${BASE}/api/movimentos`, { method: "POST", body: JSON.stringify({ tipo: "despesa", valor: 10, data: "2030-02-01", vencimento: "2030-02-01", pago: false }) })).json();
  const a2 = await (await fetch(`${BASE}/api/movimentos`, { method: "POST", body: JSON.stringify({ tipo: "despesa", valor: 20, data: "2030-03-01", vencimento: "2030-03-01", pago: false }) })).json();
  await fetch(`${BASE}/api/movimentos/${a1.id}?escopo=futuras`, { method: "DELETE" });
  list = await (await fetch(`${BASE}/api/movimentos`)).json();
  check("DELETE escopo=futuras on standalone root does not delete other unrelated movimentos", list.some((x) => x.id === a2.id), `remaining=${list.map((x) => x.valor).join(",")}`);

  // parcelas
  await fetch(`${BASE}/api/movimentos`, { method: "POST", body: JSON.stringify({ tipo: "despesa", valor: 50, vencimento: "2031-01-31", data: "2031-01-31", repete: "parcelas", qtd_parcelas: 3 }) });
  list = await (await fetch(`${BASE}/api/movimentos`)).json();
  const parc = list.filter((x) => x.valor === 50).map((x) => x.vencimento).sort();
  check("parcelas creates 3", parc.length === 3, parc.join(","));
  check("parcelas keep parent_id link", list.filter((x) => x.valor === 50 && x.parent_id).length === 2, JSON.stringify(list.filter((x) => x.valor === 50)));
  check("parcela dates stay end-of-month (no 31->03 overflow)", parc[1] === "2031-02-28", parc.join(","));

  // ---- Shim: notas
  r = await fetch(`${BASE}/api/notas`, { method: "POST", body: JSON.stringify({ titulo: "TEST_n", corpo: "x" }) });
  const n = await r.json();
  check("shim POST /api/notas", r.status === 200 && n.id);
  await fetch(`${BASE}/api/notas/${n.id}`, { method: "PATCH", body: JSON.stringify({ titulo: "TEST_n2" }) });
  let notas = await (await fetch(`${BASE}/api/notas`)).json();
  check("shim PATCH nota", notas[0]?.titulo === "TEST_n2", JSON.stringify(notas));
  await fetch(`${BASE}/api/notas/${n.id}`, { method: "DELETE" });
  notas = await (await fetch(`${BASE}/api/notas`)).json();
  check("shim DELETE nota", notas.length === 0);

  // ---- Shim: other /api/* (relatorio.tsx uses /api/dashboard, /api/dividas, /api/devedores, /api/dividas-pagas)
  r = await fetch(`${BASE}/api/dashboard`);
  check("shim /api/dashboard served offline (relatorio.tsx depends on it)", r.status === 200, `status=${r.status}`);
  // undefined BASE (if EXPO_PUBLIC_BACKEND_URL removed) must still be intercepted
  let leaked = false;
  try { await fetch(`undefined/api/movimentos`); } catch (err) { leaked = String(err).includes("REAL_NETWORK_FETCH"); }
  check("shim intercepts when BASE is undefined ('undefined/api/...')", !leaked);

  // ---- Loan lifecycle: prorrogar pagar agora -> juros recebidos; quitar -> dividas pagas
  const e2 = await localdb.createEmprestimo({ client_name: "TEST_Life", valor_principal: 1000, taxa: 10, periodo_taxa: "mensal", tipo_juros: "simples", prazo_dias: 30 });
  await localdb.prorrogarEmprestimo(e2.id, 30, true);
  let jm = await localdb.jurosPorMes();
  console.log("INFO jurosPorMes after prorrogar pagar agora:", JSON.stringify(jm).slice(0, 200));
  let s2 = await localdb.dashboard();
  check("juros_recebido_consolidado counts juros received on OPEN loan (100)", s2.juros_recebido_consolidado >= 100, s2.juros_recebido_consolidado);
  await localdb.quitarEmprestimo(e2.id);
  const dp = await localdb.dividasPagas();
  console.log("INFO dividasPagas after quitar:", JSON.stringify(dp).slice(0, 200));
  s2 = await localdb.dashboard();
  check("dashboard emprestimos_abertos excludes quitado", s2.emprestimos_abertos === 1, s2.emprestimos_abertos);
  const dv = await localdb.devedores();
  check("devedores excludes quitado loan (only TEST_Emp 1000)", dv.qtd_clientes === 1, JSON.stringify(dv).slice(0, 200));
  // capital_emprestado must not keep counting quitado loans in saldo_caixa (principal returned)
  console.log("INFO saldo_caixa after quitar e2 (expect principal+juros back):", s2.saldo_caixa);

  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
})();
