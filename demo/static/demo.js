// DEMONSTRACAO: servidor de mentira dentro do navegador. Nada aqui e real: sem servidor, sem GPS, sem camera, sem
// cadeia de integridade de verdade. Os dados sao inventados e ficam so no localStorage deste aparelho.
// As respostas copiam o formato de backend/app/main.py; o front-end e o mesmo do app (copiado por gerar_demo.py).
(() => {
  "use strict";
  const CHAVE = "ponto-demo-v1";
  const SCRIPT = document.currentScript;
  const OUTRO = SCRIPT.dataset.outro; // caminho relativo para a outra tela (RH <-> funcionario)
  const E_RH = SCRIPT.dataset.tela === "rh";
  const LOJA = { lat: -23.5505, lon: -46.6333, raio_m: 150 };
  const TOL = 5;
  const H = 3600000;
  const NOMES = { entrada: "entrada", saida_intervalo: "saída para o intervalo", volta_intervalo: "volta do intervalo", saida: "saída" };
  const ROT = ["entrada", "saida_intervalo", "volta_intervalo", "saida"];
  const MIN = [480, 720, 780, 1020]; // 08:00, 12:00, 13:00, 17:00
  const FUNC = [
    { id: 2, nome: "Ana Souza", email: "ana@demo.local" },
    { id: 3, nome: "Bruno Lima", email: "bruno@demo.local" },
    { id: 4, nome: "Carla Dias", email: "carla@demo.local" },
  ];
  const RH_USER = { id: 1, nome: "Marina (RH)" };

  // ---------- tempo (fuso da loja fixo em -03:00) ----------
  const p2 = (n) => String(n).padStart(2, "0");
  const dia = (ms) => new Date(ms - 3 * H).toISOString().slice(0, 10);
  const utcIso = (ms) => new Date(ms).toISOString().slice(0, 19) + "+00:00";
  const localIso = (ms) => new Date(ms - 3 * H).toISOString().slice(0, 19) + "-03:00";
  const doDia = (d, min) => Date.parse(`${d}T00:00:00-03:00`) + min * 60000;
  const semana = (d) => (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 = segunda
  const maisDias = (d, n) => dia(Date.parse(`${d}T12:00:00-03:00`) + n * 86400000);
  const util = (d) => semana(d) < 5;
  const hhmm = (min) => `${p2(Math.floor(min / 60))}:${p2(min % 60)}`;

  async function sha(texto) {
    if (globalThis.crypto?.subtle) {
      const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
      return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
    }
    return Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  }

  // ---------- estado ----------
  let est = null;
  const salvar = () => localStorage.setItem(CHAVE, JSON.stringify(est));

  async function novaMarcacao(fid, ms, lat, lon, prec, disp) {
    const nsr = est.marc.length + 1;
    const prev = est.marc.length ? est.marc[est.marc.length - 1].hmac : "0".repeat(64);
    const ts = utcIso(ms);
    const m = { nsr, funcionario_id: fid, ts_utc: ts, lat, lon, precisao_m: prec, dentro_area: true, justificativa_id: null,
      dispositivo_id: disp, hmac: await sha(`${prev}\n${nsr}|${fid}|${ts}`) };
    est.marc.push(m);
    return m;
  }

  async function novoAjuste(fid, ms, motivo, origem, justId) {
    const id = est.ajustes.length + 1;
    const prev = est.ajustes.length ? est.ajustes[est.ajustes.length - 1].hmac : "0".repeat(64);
    const a = { id, funcionario_id: fid, rh_id: RH_USER.id, ts_utc: utcIso(ms), motivo, origem, justificativa_id: justId ?? null,
      criado_em: utcIso(Date.now()), hmac: await sha(`${prev}\najuste|${id}|${fid}|${ms}|${motivo}`) };
    est.ajustes.push(a);
    return a;
  }

  async function semear() {
    const agora = Date.now();
    const hoje = dia(agora);
    est = { v: 2, dia: hoje, vig: "", marc: [], ajustes: [], just: [], fotos: {}, local: "dentro" };
    const passados = [];
    for (let d = maisDias(hoje, -1); passados.length < 5; d = maisDias(d, -1)) if (util(d)) passados.push(d);
    est.vig = passados[passados.length - 1]; // horario vale a partir do primeiro dia semeado
    const lote = [];
    FUNC.forEach((f, fi) => {
      passados.forEach((d, di) => ROT.forEach((r, si) => {
        let off = ((di * 7 + si * 3 + fi) % 5) - 1;
        if (f.id === 3 && di === 0 && si === 0) off = 14; // Bruno: entrada atrasada no ultimo dia util
        if (f.id === 4 && di === 2 && si === 0) off = -12; // Carla: entrada antecipada
        lote.push({ fid: f.id, ms: doDia(d, MIN[si] + off) + (fi * 7 + si) * 1000, sem: f.id === 3 && di === 1 && si === 3 });
      }));
      // Hoje: todos ja bateram o que venceu, menos a saida da Ana (a que voce vai bater na demo).
      ROT.forEach((r, si) => {
        if (f.id === 2 && si === 3) return;
        const ms = doDia(hoje, MIN[si] + (fi % 3) - 1) + fi * 1000;
        if (ms < agora - 60000) lote.push({ fid: f.id, ms, sem: false });
      });
    });
    lote.sort((a, b) => a.ms - b.ms);
    for (const x of lote) {
      const m = await novaMarcacao(x.fid, x.ms, LOJA.lat, LOJA.lon, 9, "demo-cel");
      if (!x.sem) est.fotos[m.nsr] = true;
    }
    // Uma justificativa pendente e um ajuste do RH, para as telas do RH nao ficarem vazias.
    est.just.push({ id: 1, funcionario_id: 3, texto: "O GPS não confirmou minha localização na portaria do estoque e o botão ficou travado. Bati o ponto assim que consegui sinal.",
      status: "pendente", ts_utc: utcIso(doDia(passados[0], 461)), lat: LOJA.lat + 0.0034, lon: LOJA.lon, distancia_m: 378 });
    await novoAjuste(4, doDia(passados[3], 480), "Entrega externa autorizada pelo gerente.", "rh");
    salvar();
  }

  async function garantirEstado() {
    if (est) return;
    try { est = JSON.parse(localStorage.getItem(CHAVE)); } catch { est = null; }
    // Dados relativos a hoje: no dia seguinte a demo recomeca para as datas fazerem sentido.
    if (!est || est.v !== 2 || est.dia !== dia(Date.now())) {
      const local = est?.local;
      await semear();
      if (local) est.local = local;
    }
  }

  // ---------- horario e situacao (copia simplificada de backend/app/horario.py) ----------
  function slotsDo(d) {
    if (!util(d) || d < est.vig) return [];
    return ROT.map((r, i) => ({ rotulo: r, dt: doDia(d, MIN[i]), dia: d }));
  }

  function avaliar(marcas, dias, agora) {
    const slots = [];
    for (let d = maisDias(dias[0], -1); d <= maisDias(dias[dias.length - 1], 1); d = maisDias(d, 1)) slots.push(...slotsDo(d));
    const ord = [...marcas].sort((a, b) => a.ms - b.ms);
    const pares = [];
    ord.forEach((m, mi) => slots.forEach((s, si) => { if (Math.abs(m.ms - s.dt) <= 6 * H) pares.push([Math.abs(m.ms - s.dt), m.ms, mi, si]); }));
    pares.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
    const usados = new Set(), casada = {};
    for (const [, , mi, si] of pares) { if (mi in casada || usados.has(si)) continue; casada[mi] = si; usados.add(si); }
    const res = {};
    ord.forEach((m, mi) => {
      if (!(mi in casada)) { res[m.chave] = { situacao: "fora_de_escala", diferenca_min: null, rotulo: null, esperado: null }; return; }
      const s = slots[casada[mi]];
      const dif = Math.round((m.ms - s.dt) / 60000);
      const sit = Math.abs(dif) <= TOL ? "no_horario" : dif < 0 ? "antecipada" : "atrasada";
      res[m.chave] = { situacao: sit, diferenca_min: dif, rotulo: s.rotulo, esperado: hhmm((s.dt - doDia(s.dia, 0)) / 60000) };
    });
    const ausentes = [];
    slots.forEach((s, i) => {
      if (usados.has(i) || s.dia < dias[0] || s.dia > dias[dias.length - 1]) return;
      if (s.dt + TOL * 60000 < agora) {
        ausentes.push({ rotulo: s.rotulo, nome: NOMES[s.rotulo], dia: s.dia, esperado: hhmm((s.dt - doDia(s.dia, 0)) / 60000), esperado_local: localIso(s.dt) });
      }
    });
    return [res, ausentes];
  }

  function parear(marc) {
    const out = [];
    for (let i = 0; i < marc.length;) {
      const entrada = marc[i];
      let saida = null;
      if (i + 1 < marc.length && Date.parse(marc[i + 1].ts_utc) - Date.parse(marc[i].ts_utc) <= 14 * H) { saida = marc[i + 1]; i += 2; } else i += 1;
      out.push({ entrada, saida });
    }
    return out;
  }

  function espelho(fid, dIni, dFim) {
    const ini = doDia(dIni, 0), fim = doDia(dFim, 0) + 86400000;
    if (!(fim > ini) || (fim - ini) / 86400000 > 401) throw erro(422, "periodo invalido (maximo de 400 dias)");
    const marc = est.marc.filter((m) => m.funcionario_id === fid && Date.parse(m.ts_utc) >= ini && Date.parse(m.ts_utc) < fim)
      .map((m) => ({ ...m, ts_local: localIso(Date.parse(m.ts_utc)), tipo: "marcacao", manual: false, ajuste_id: null, foto: est.fotos[m.nsr] ? "ok" : "sem_foto" }));
    for (const a of est.ajustes) {
      const t = Date.parse(a.ts_utc);
      if (a.funcionario_id !== fid || t < ini || t >= fim) continue;
      marc.push({ tipo: "ajuste", manual: true, nsr: null, ajuste_id: a.id, funcionario_id: fid, ts_utc: a.ts_utc, ts_local: localIso(t), lat: null, lon: null,
        precisao_m: null, dentro_area: null, justificativa_id: a.justificativa_id, dispositivo_id: null, hmac: a.hmac, motivo: a.motivo, origem: a.origem, foto: null });
    }
    marc.sort((a, b) => a.ts_utc.localeCompare(b.ts_utc) || (a.tipo === "marcacao" ? 0 : 1) - (b.tipo === "marcacao" ? 0 : 1) || (a.nsr ?? a.ajuste_id) - (b.nsr ?? b.ajuste_id));
    const dias = [];
    for (let d = dIni; d <= dFim; d = maisDias(d, 1)) dias.push(d);
    const [res, ausentes] = avaliar(marc.map((m, i) => ({ chave: i, ms: Date.parse(m.ts_utc) })), dias, Date.now());
    marc.forEach((m, i) => { m.horario = res[i]; });
    const resumo = { no_horario: 0, antecipada: 0, atrasada: 0, fora_de_escala: 0, sem_horario: 0, ausente: ausentes.length };
    marc.forEach((m) => { resumo[m.horario.situacao] += 1; });
    return { marcacoes: marc, pares: parear(marc), ausentes, resumo };
  }

  // ---------- servidor de mentira ----------
  const erro = (status, detail) => Object.assign(new Error(String(detail)), { status, detail });
  const dist = (la1, lo1, la2, lo2) => {
    const r = Math.PI / 180, a = Math.sin(((la2 - la1) * r) / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(((lo2 - lo1) * r) / 2) ** 2;
    return 12742000 * Math.asin(Math.sqrt(a));
  };
  const nomeDe = (id) => (FUNC.find((f) => f.id === id) ?? RH_USER).nome;

  function usuario(init) {
    const h = new Headers(init?.headers);
    const m = /^Bearer demo-(\d+)$/.exec(h.get("authorization") ?? "");
    if (!m) throw erro(401, "token ausente");
    const id = Number(m[1]);
    return id === RH_USER.id ? { id, role: "hr" } : { id, role: "employee" };
  }
  const soRh = (u) => { if (u.role !== "hr") throw erro(403, "apenas RH"); };

  function csv(linhas) {
    const seguro = (v) => { const s = v == null ? "" : String(v); return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; };
    return linhas.map((l) => l.map(seguro).join(";")).join("\n") + "\n";
  }

  async function rota(metodo, url, init) {
    const p = url.pathname, q = url.searchParams;
    await garantirEstado();

    if (p === "/auth/login" && metodo === "POST") {
      const b = JSON.parse(init.body);
      const email = String(b.email || "").toLowerCase();
      if (email.startsWith("rh")) return { access_token: `demo-${RH_USER.id}`, token_type: "bearer" };
      const f = FUNC.find((x) => email.startsWith(x.email.split("@")[0])) ?? FUNC[0];
      return { access_token: `demo-${f.id}`, token_type: "bearer" };
    }
    const u = usuario(init);

    if (p === "/loja") return LOJA;

    if (p === "/horario/hoje") {
      const hoje = dia(Date.now());
      if (!util(hoje) || hoje < est.vig) return { data: hoje, situacao: "folga", esperados: [], feitas: 0, proximo: null, sem_batida: [] };
      const d = espelho(u.id, hoje, hoje);
      const esperados = ROT.map((r, i) => ({ rotulo: r, nome: NOMES[r], hora: hhmm(MIN[i]) }));
      const casados = new Set(d.marcacoes.map((m) => m.horario.rotulo).filter(Boolean));
      const vencidos = new Set(d.ausentes.map((a) => a.rotulo));
      const pend = esperados.filter((e) => !casados.has(e.rotulo) && !vencidos.has(e.rotulo));
      return { data: hoje, situacao: "trabalho", esperados, tolerancia_min: TOL, feitas: d.marcacoes.length, proximo: pend[0] ?? null, sem_batida: d.ausentes };
    }

    if (p === "/marcacoes" && metodo === "POST") {
      const b = JSON.parse(init.body);
      const dm = dist(b.lat, b.lon, LOJA.lat, LOJA.lon);
      if (dm > LOJA.raio_m) throw erro(403, { motivo: "fora_da_area", distancia_m: Math.round(dm), tentativa_id: 1 });
      const m = await novaMarcacao(u.id, Date.now(), b.lat, b.lon, b.precisao_m, b.dispositivo_id);
      salvar();
      let horario = null;
      try { horario = espelho(u.id, dia(Date.now()), dia(Date.now())).marcacoes.find((x) => x.nsr === m.nsr).horario; } catch { /* so aviso */ }
      return { nsr: m.nsr, ts_utc: m.ts_utc, hmac: m.hmac, horario };
    }

    let r;
    if ((r = /^\/marcacoes\/(\d+)\/foto$/.exec(p)) && metodo === "POST") {
      const nsr = Number(r[1]);
      const m = est.marc.find((x) => x.nsr === nsr);
      if (!m || m.funcionario_id !== u.id) throw erro(403, "so a propria batida");
      if (est.fotos[nsr]) throw erro(409, "esta batida ja tem foto");
      est.fotos[nsr] = true;
      salvar();
      return { nsr, sha256: await sha(`foto${nsr}`) };
    }

    if (p === "/marcacoes/me") return espelho(u.id, q.get("data_ini"), q.get("data_fim"));

    soRh(u);

    if (p === "/rh/funcionarios") return FUNC;
    if (p === "/rh/marcacoes") return espelho(Number(q.get("funcionario_id")), q.get("data_ini"), q.get("data_fim"));

    if ((r = /^\/rh\/fotos\/(\d+)$/.exec(p))) {
      const nsr = Number(r[1]);
      if (!est.fotos[nsr]) throw erro(404, "sem foto");
      return { __foto: nsr };
    }

    if (p === "/rh/horarios") {
      const dias = [0, 1, 2, 3, 4, 5, 6].map((d) => d < 5
        ? { dia: d, folga: false, entrada: "08:00", intervalo_ini: "12:00", intervalo_fim: "13:00", saida: "17:00" }
        : { dia: d, folga: true });
      const vig = est.vig;
      return FUNC.map((f) => ({ funcionario_id: f.id, nome: f.nome, versoes: [{ vigencia: vig, tolerancia_min: TOL, dias }] }));
    }

    if (p === "/rh/justificativas" && metodo === "GET") {
      const st = q.get("status") ?? "pendente";
      return est.just.filter((j) => j.status === st).map((j) => {
        const t = Date.parse(j.ts_utc);
        const b = est.marc.filter((m) => m.funcionario_id === j.funcionario_id && Date.parse(m.ts_utc) > t && Date.parse(m.ts_utc) <= t + 30 * 60000)[0];
        return { ...j, nome: nomeDe(j.funcionario_id), ts_local: localIso(t), batida_dentro_apos: b ? localIso(Date.parse(b.ts_utc)) : null };
      });
    }
    if ((r = /^\/rh\/justificativas\/(\d+)$/.exec(p)) && metodo === "POST") {
      const j = est.just.find((x) => x.id === Number(r[1]));
      if (!j) throw erro(404, "justificativa nao encontrada");
      if (j.status !== "pendente") throw erro(409, "justificativa ja decidida");
      const { aprovar } = JSON.parse(init.body);
      j.status = aprovar ? "aprovada" : "recusada";
      let ajuste = null;
      if (aprovar) {
        const a = await novoAjuste(j.funcionario_id, Date.parse(j.ts_utc), j.texto, "justificativa", j.id);
        ajuste = { ajuste_id: a.id, hmac: a.hmac };
      }
      salvar();
      return { id: j.id, status: j.status, ajuste };
    }

    if (p === "/rh/ajustes" && metodo === "GET") {
      return [...est.ajustes].reverse().slice(0, 50).map((a) => ({ id: a.id, funcionario_id: a.funcionario_id, funcionario: nomeDe(a.funcionario_id),
        lancado_por: RH_USER.nome, ts_utc: a.ts_utc, motivo: a.motivo, origem: a.origem, criado_em: a.criado_em, ts_local: localIso(Date.parse(a.ts_utc)) }));
    }
    if (p === "/rh/ajustes" && metodo === "POST") {
      const b = JSON.parse(init.body);
      const ms = Date.parse(`${b.ts_local}:00-03:00`);
      if (Number.isNaN(ms)) throw erro(422, "data e hora invalidas");
      if (ms > Date.now() + 60000) throw erro(422, "a hora nao pode estar no futuro");
      if (ms < Date.now() - 45 * 86400000) throw erro(422, "a hora nao pode ser de mais de 45 dias atras");
      if (!FUNC.some((f) => f.id === b.funcionario_id)) throw erro(404, "funcionario nao encontrado");
      const a = await novoAjuste(b.funcionario_id, ms, String(b.motivo).trim(), "rh");
      salvar();
      return { ajuste_id: a.id, hmac: a.hmac };
    }

    if (p === "/rh/integridade") {
      const um = est.marc[est.marc.length - 1], aj = est.ajustes[est.ajustes.length - 1];
      return { ok: true, total: est.marc.length, ultimo_nsr: est.marc.length, ultimo_hmac: um?.hmac ?? null, total_ajustes: est.ajustes.length,
        ultimo_ajuste: est.ajustes.length, ultimo_ajuste_hmac: aj?.hmac ?? null, ultimo_horario: 1, ultimo_horario_hmac: await sha("demo-horarios"), problemas: [] };
    }

    if (p === "/rh/export.csv" || p === "/rh/ajustes.csv") {
      const ini = doDia(q.get("data_ini"), 0), fim = doDia(q.get("data_fim"), 0) + 86400000;
      if (p === "/rh/export.csv") {
        const linhas = [["nsr", "funcionario_id", "ts_utc", "ts_local", "dentro_area", "justificativa_id", "dispositivo_id", "hmac"]];
        est.marc.filter((m) => Date.parse(m.ts_utc) >= ini && Date.parse(m.ts_utc) < fim)
          .forEach((m) => linhas.push([m.nsr, m.funcionario_id, m.ts_utc, localIso(Date.parse(m.ts_utc)), true, "", m.dispositivo_id, m.hmac]));
        return { __csv: csv(linhas) };
      }
      const linhas = [["ajuste_id", "funcionario_id", "ts_utc", "ts_local", "origem", "justificativa_id", "rh_id", "lancado_por", "motivo", "criado_em", "hmac"]];
      est.ajustes.filter((a) => Date.parse(a.ts_utc) >= ini && Date.parse(a.ts_utc) < fim)
        .forEach((a) => linhas.push([a.id, a.funcionario_id, a.ts_utc, localIso(Date.parse(a.ts_utc)), a.origem, a.justificativa_id ?? "", a.rh_id, RH_USER.nome, a.motivo, a.criado_em, a.hmac]));
      return { __csv: csv(linhas) };
    }
    throw erro(404, "rota inexistente na demo");
  }

  function fotoDemo(nsr) {
    const c = document.createElement("canvas");
    c.width = 480; c.height = 480;
    desenharRosto(c.getContext("2d"), 480, `NSR ${nsr}`);
    return new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.8));
  }

  function desenharRosto(x, n, legenda) {
    x.fillStyle = "#2a2d36"; x.fillRect(0, 0, n, n);
    x.fillStyle = "#4a4f5c"; x.beginPath(); x.arc(n / 2, n * 0.42, n * 0.17, 0, 7); x.fill();
    x.beginPath(); x.ellipse(n / 2, n * 0.92, n * 0.3, n * 0.28, 0, 0, 7); x.fill();
    x.fillStyle = "#fff"; x.textAlign = "center"; x.font = `600 ${Math.round(n * 0.05)}px sans-serif`;
    x.fillText("FOTO DE DEMONSTRAÇÃO", n / 2, n * 0.08);
    x.font = `${Math.round(n * 0.045)}px sans-serif`; x.fillStyle = "#c5c9d3";
    x.fillText(legenda, n / 2, n * 0.97);
  }

  const fetchReal = window.fetch.bind(window);
  const API = /^\/(auth|loja|horario|marcacoes|rh)(\/|$)/;
  window.fetch = async (entrada, init = {}) => {
    const url = new URL(typeof entrada === "string" ? entrada : entrada.url, location.href);
    if (url.origin !== location.origin || !API.test(url.pathname)) return fetchReal(entrada, init);
    const cab = { "content-type": "application/json", date: new Date().toUTCString() };
    try {
      const r = await rota((init.method || "GET").toUpperCase(), url, init);
      if (r && r.__csv !== undefined) return new Response(r.__csv, { status: 200, headers: { ...cab, "content-type": "text/csv; charset=utf-8" } });
      if (r && r.__foto !== undefined) return new Response(await fotoDemo(r.__foto), { status: 200, headers: { ...cab, "content-type": "image/jpeg" } });
      const criado = (init.method || "GET").toUpperCase() === "POST" && /^\/(marcacoes|rh\/ajustes)/.test(url.pathname);
      return new Response(JSON.stringify(r), { status: criado ? 201 : 200, headers: cab });
    } catch (e) {
      if (!e.status) { console.error(e); return new Response(JSON.stringify({ detail: "erro na demo" }), { status: 500, headers: cab }); }
      return new Response(JSON.stringify({ detail: e.detail }), { status: e.status, headers: cab });
    }
  };

  // ---------- localizacao e camera de mentira ----------
  const ouvintes = new Map();
  let proxId = 1;
  const posicao = () => {
    const fora = (est?.local ?? JSON.parse(localStorage.getItem(CHAVE) || "{}").local) === "fora";
    return { coords: { latitude: LOJA.lat + (fora ? 0.01 : 0), longitude: LOJA.lon, accuracy: 8, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() };
  };
  const disparar = () => ouvintes.forEach((ok) => ok(posicao()));
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
    getCurrentPosition: (ok) => setTimeout(() => ok(posicao()), 150),
    watchPosition: (ok) => { const id = proxId++; ouvintes.set(id, ok); setTimeout(() => ok(posicao()), 300); return id; },
    clearWatch: (id) => ouvintes.delete(id),
  } });
  setInterval(disparar, 3000); // o app descarta sinal velho: renova como um GPS de verdade

  const gum = async () => {
    const c = document.createElement("canvas");
    c.width = 480; c.height = 480;
    const x = c.getContext("2d");
    const pinta = () => desenharRosto(x, 480, new Date().toLocaleTimeString("pt-BR"));
    pinta();
    const stream = c.captureStream(10);
    const t = setInterval(() => { if (stream.getTracks().every((k) => k.readyState === "ended")) clearInterval(t); else pinta(); }, 200);
    return stream;
  };
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: gum } });

  // ---------- faixa DEMO ----------
  document.addEventListener("DOMContentLoaded", () => {
    const css = document.createElement("style");
    css.textContent = `.demo-faixa{position:sticky;top:0;z-index:9999;display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;justify-content:center;
      padding:calc(env(safe-area-inset-top,0px) + 6px) 10px 6px;background:#ffd84a;color:#1b1500;font:600 13px/1.3 system-ui,sans-serif}
      .demo-faixa select,.demo-faixa button,.demo-faixa a{font:inherit;color:#1b1500;background:#fff6c9;border:1px solid #1b150055;border-radius:8px;padding:5px 9px;min-height:32px;text-decoration:none}`;
    document.head.append(css);
    const f = document.createElement("div");
    f.className = "demo-faixa";
    f.setAttribute("role", "region");
    f.setAttribute("aria-label", "Aviso de demonstração");
    const t = document.createElement("span");
    t.textContent = "DEMO · dados fictícios";
    f.append(t);
    if (!E_RH) {
      const s = document.createElement("select");
      s.setAttribute("aria-label", "Onde você está na demonstração");
      s.innerHTML = '<option value="dentro">Estou na loja</option><option value="fora">Estou fora da loja</option>';
      try { s.value = JSON.parse(localStorage.getItem(CHAVE) || "{}").local || "dentro"; } catch { /* padrao */ }
      s.addEventListener("change", async () => { await garantirEstado(); est.local = s.value; salvar(); disparar(); });
      f.append(s);
    }
    const a = document.createElement("a");
    a.href = OUTRO;
    a.textContent = E_RH ? "Ver como funcionário" : "Ver como RH";
    const r = document.createElement("button");
    r.type = "button";
    r.textContent = "Reiniciar demo";
    r.addEventListener("click", () => { localStorage.removeItem(CHAVE); sessionStorage.clear(); location.reload(); });
    f.append(a, r);
    document.body.prepend(f);
    // Campos ja preenchidos: qualquer e-mail e senha entram na demonstracao.
    const email = document.querySelector('#form-login [name=email]'), senha = document.querySelector('#form-login [name=password]');
    if (email && senha) {
      email.defaultValue = email.value = E_RH ? "rh@demo.local" : "ana@demo.local";
      senha.defaultValue = senha.value = "demonstracao";
      const nota = document.createElement("p");
      nota.className = "estado";
      nota.textContent = "Demonstração: qualquer e-mail e senha entram. Não digite dados reais.";
      document.getElementById("form-login").prepend(nota);
    }
  });
})();
