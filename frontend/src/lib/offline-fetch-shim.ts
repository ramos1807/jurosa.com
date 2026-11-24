// Offline fetch shim.
//
// A few legacy screens (despesas.tsx, notas.tsx, movimentos.tsx) still call
// `fetch("${BASE}/api/movimentos/...")` directly rather than using api.ts.
// Instead of rewriting them, we install a tiny global fetch wrapper that
// intercepts these URLs and routes them to localdb. Anything else falls
// through to the real fetch (used by expo/metro, image loaders, etc).
//
// Import this once from `_layout.tsx` to activate it app-wide.

import { localdb } from "./localdb";

type Json = Record<string, any>;

const asJson = (data: any, status = 200): Response => {
  const body = JSON.stringify(data ?? null);
  return new Response(body, {
    status,
    headers: { "Content-Type": "application/json" },
  });
};

const ok = (data: any) => asJson(data, 200);
const err = (message: string, status = 400) =>
  asJson({ detail: message }, status);

const pad2 = (n: number) => String(n).padStart(2, "0");
const todayLocalISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};
// Soma N meses a uma data ISO (YYYY-MM-DD) sem fuso e limitando o dia
// ao último dia do mês (31/01 + 1 mês = 28/02 ou 29/02).
const addMonthsISO = (iso: string, n: number) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map((x) => parseInt(x, 10));
  const total = (m - 1) + n;
  const ny = y + Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const lastDay = new Date(ny, nm, 0).getDate();
  return `${ny}-${pad2(nm)}-${pad2(Math.min(d, lastDay))}`;
};

// --------- /api/movimentos handlers ---------
async function handleMovimentos(
  path: string,
  method: string,
  body: Json | null,
  search: URLSearchParams,
): Promise<Response> {
  // GET /api/movimentos  → list (optionally filter by tipo)
  if (path === "/api/movimentos" && method === "GET") {
    let list = await localdb.listMovimentos();
    const tipo = search.get("tipo");
    if (tipo) list = list.filter((m) => m.tipo === tipo);
    return ok(list);
  }
  // POST /api/movimentos → create
  if (path === "/api/movimentos" && method === "POST") {
    const b = body || {};
    const rep = b.repete || null;
    const serieTipo: "parcelado" | "fixo" | null =
      rep === "parcelado" || rep === "parcelas"
        ? "parcelado"
        : rep === "fixo"
          ? "fixo"
          : null;
    const qtdRaw = parseInt(String(b.qtd_parcelas ?? "1"), 10);
    const qtd = serieTipo === "fixo"
      ? (qtdRaw > 1 ? qtdRaw : 12)
      : Math.max(1, qtdRaw || 1);
    const baseVenc: string = b.vencimento || b.data || todayLocalISO();
    const descBase = String(b.descricao || "").trim();
    const descFor = (i: number) =>
      serieTipo === "parcelado" && qtd > 1
        ? `${descBase} ${i}/${qtd}`.trim()
        : descBase;

    const first = await localdb.criarMovimento({
      ...b,
      tipo: b.tipo,
      valor: Number(b.valor || 0),
      descricao: descFor(1),
      data: b.data,
      vencimento: b.vencimento,
      pago: !!b.pago,
      repete: serieTipo,
      qtd_parcelas: serieTipo ? qtd : null,
      parcela_num: serieTipo ? 1 : null,
      parent_id: null,
    } as any);

    if (serieTipo && qtd > 1) {
      await localdb.updateMovimento(first.id, {
        serie_id: first.id,
        serie_tipo: serieTipo,
      } as any);
      for (let i = 1; i < qtd; i++) {
        const iso = addMonthsISO(baseVenc, i);
        await localdb.criarMovimento({
          tipo: b.tipo,
          valor: Number(b.valor || 0),
          descricao: descFor(i + 1),
          data: iso,
          vencimento: iso,
          pago: false,
          repete: serieTipo,
          qtd_parcelas: qtd,
          parcela_num: i + 1,
          parent_id: first.id,
          serie_id: first.id,
          serie_tipo: serieTipo,
        } as any);
      }
    }
    return ok(first);
  }
  // PATCH /api/movimentos/:id
  const m = path.match(/^\/api\/movimentos\/([^/]+)$/);
  if (m) {
    const id = m[1];
    if (method === "PATCH") {
      const updated = await localdb.updateMovimento(id, body || {});
      return ok(updated);
    }
    if (method === "DELETE") {
      // Escopo "futuras": apaga este + as próximas da mesma série.
      const escopo = search.get("escopo");
      if (escopo === "futuras") {
        const all = await localdb.listMovimentos();
        const target = all.find((x) => x.id === id);
        if (!target) {
          await localdb.deleteMovimento(id);
          return ok({ ok: true });
        }
        // "mesma série": mesmo serie_id (ou parent_id/id para dados antigos).
        const serieOf = (x: any) => x.serie_id || x.parent_id || x.id;
        const seriesId = serieOf(target);
        const fromDate = (target as any).vencimento || target.data || "";
        for (const mv of all) {
          if (
            serieOf(mv) === seriesId &&
            (((mv as any).vencimento || mv.data || "") >= fromDate)
          ) {
            await localdb.deleteMovimento(mv.id);
          }
        }
      } else {
        await localdb.deleteMovimento(id);
      }
      return ok({ ok: true });
    }
  }
  // POST /api/movimentos/:id/pagar
  const pagarM = path.match(/^\/api\/movimentos\/([^/]+)\/pagar$/);
  if (pagarM && method === "POST") {
    const id = pagarM[1];
    const updated = await localdb.updateMovimento(id, {
      pago: true,
      // @ts-expect-error extra field
      data_pagamento: todayLocalISO(),
      data: todayLocalISO(),
    });
    return ok(updated);
  }
  // POST /api/movimentos/:id/desfazer-pagamento
  const desfazerM = path.match(/^\/api\/movimentos\/([^/]+)\/desfazer-pagamento$/);
  if (desfazerM && method === "POST") {
    const id = desfazerM[1];
    const all = await localdb.listMovimentos();
    const cur = all.find((x) => x.id === id);
    const updated = await localdb.updateMovimento(id, {
      pago: false,
      // @ts-expect-error extra field
      data_pagamento: null,
      data: cur?.vencimento || cur?.data || todayLocalISO(),
    });
    return ok(updated);
  }
  return err(`movimentos route not handled: ${method} ${path}`, 404);
}

// --------- /api/notas handlers ---------
async function handleNotas(
  path: string,
  method: string,
  body: Json | null,
): Promise<Response> {
  if (path === "/api/notas" && method === "GET") {
    const list = await localdb.listNotas();
    return ok(list);
  }
  if (path === "/api/notas" && method === "POST") {
    const n = await localdb.createNota(body || {});
    return ok(n);
  }
  const m = path.match(/^\/api\/notas\/([^/]+)$/);
  if (m) {
    const id = m[1];
    if (method === "PATCH" || method === "PUT") {
      const n = await localdb.updateNota(id, body || {});
      return ok(n);
    }
    if (method === "DELETE") {
      await localdb.deleteNota(id);
      return ok({ ok: true });
    }
  }
  return err(`notas route not handled: ${method} ${path}`, 404);
}

export function installOfflineFetchShim() {
  if ((globalThis as any).__jurosa_shim_installed) return;
  (globalThis as any).__jurosa_shim_installed = true;

  const originalFetch = globalThis.fetch.bind(globalThis);

  (globalThis as any).fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : (input as Request).url;

    // Intercept anything that matches /api/movimentos or /api/notas
    // (regardless of domain prefix — e.g. http://x/api/movimentos).
    try {
      const u = new URL(url, "http://_");
      const path = u.pathname.replace(/\/+$/, "");
      const method = (init?.method || "GET").toUpperCase();
      let body: Json | null = null;
      if (init?.body && typeof init.body === "string") {
        try {
          body = JSON.parse(init.body);
        } catch {
          body = null;
        }
      }

      if (path.startsWith("/api/movimentos")) {
        return await handleMovimentos(path, method, body, u.searchParams);
      }
      if (path.startsWith("/api/notas")) {
        return await handleNotas(path, method, body);
      }
      // Rotas somente-leitura usadas pela tela de Relatório e outras telas.
      if (path === "/api/dashboard" && method === "GET") {
        return ok(await localdb.dashboard());
      }
      if (path === "/api/dividas" && method === "GET") {
        return ok(await localdb.dividas());
      }
      if (path === "/api/devedores" && method === "GET") {
        return ok(await localdb.devedores());
      }
      if (path === "/api/dividas-pagas" && method === "GET") {
        return ok(await localdb.dividasPagas());
      }
      if (path === "/api/juros-mensal" && method === "GET") {
        return ok(await localdb.jurosPorMes());
      }
      // Other /api/* endpoints in legacy screens → dead letter.
      if (path.startsWith("/api/")) {
        return err(`Endpoint não disponível offline: ${path}`, 503);
      }
    } catch {
      // fall through
    }

    return originalFetch(input as any, init);
  };
}
