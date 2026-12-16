// Helpers de formatacao e de DOM. Texto vindo do servidor entra sempre por textContent (nada de innerHTML).

export function h(tag, attrs = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const f of filhos.flat()) {
    if (f === null || f === undefined || f === false) continue;
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return el;
}

export const hexAleatorio = (bytes) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");

// ts_local vem do servidor no fuso da loja: "2026-12-10T08:02:00-03:00"
export const horaLocal = (tsLocal) => tsLocal.slice(11, 16);
export const dataLocal = (tsLocal) => {
  const [a, m, d] = tsLocal.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
};

export const fmtDistancia = (m) =>
  m >= 1000 ? `${(m / 1000).toFixed(1).replace(".", ",")} km` : `${Math.round(m)} m`;

// Mesma formula do servidor (haversine), em metros.
export function distanciaM(lat1, lon1, lat2, lon2) {
  const rad = (g) => (g * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

// ---- Horario de trabalho: textos e etiquetas (a situacao vem calculada do servidor) ----
export const NOMES_ROTULO = {
  entrada: "entrada",
  saida_intervalo: "saída para o intervalo",
  volta_intervalo: "volta do intervalo",
  saida: "saída",
};

// Texto curto so para o que e irregular. "No horario" e "sem horario" nao viram etiqueta.
export function textoSituacao(hr) {
  if (!hr) return null;
  const nome = NOMES_ROTULO[hr.rotulo] ?? "batida";
  const n = hr.diferenca_min == null ? 0 : Math.abs(hr.diferenca_min);
  if (hr.situacao === "antecipada") return `${nome} ${n} min antes do horário`;
  if (hr.situacao === "atrasada") return `${nome} ${n} min depois do horário`;
  if (hr.situacao === "fora_de_escala") return "fora da escala";
  return null;
}

export function chipsDeHorario(par) {
  return [par.entrada, par.saida]
    .map((item) => (item ? textoSituacao(item.horario) : null))
    .filter(Boolean)
    .map((t) => h("span", { class: "chip erro" }, t));
}

export function textoResumo(r) {
  if (!r) return "";
  const partes = [];
  if (r.atrasada) partes.push(`${r.atrasada} atrasada${r.atrasada > 1 ? "s" : ""}`);
  if (r.antecipada) partes.push(`${r.antecipada} antecipada${r.antecipada > 1 ? "s" : ""}`);
  if (r.fora_de_escala) partes.push(`${r.fora_de_escala} fora da escala`);
  if (r.ausente) partes.push(`${r.ausente} sem batida`);
  return partes.length ? `Fora do horário neste período: ${partes.join(", ")}.` : "";
}

// Resumo do periodo e batidas esperadas sem registro (nos dois espelhos).
export function blocoDeHorario(dados) {
  const nos = [];
  const resumo = textoResumo(dados.resumo);
  if (resumo) nos.push(h("p", { class: "estado" }, resumo));
  if (dados.ausentes?.length) {
    // Uma linha por dia: um mes inteiro sem registros nao pode virar uma parede de etiquetas.
    const porDia = new Map();
    for (const a of dados.ausentes) {
      if (!porDia.has(a.dia)) porDia.set(a.dia, []);
      porDia.get(a.dia).push(`${a.nome} ${a.esperado}`);
    }
    nos.push(
      h(
        "section",
        { class: "dia" },
        h("h2", { class: "dia-titulo" }, "Batidas esperadas sem registro"),
        ...[...porDia].map(([dia, itens]) => h("p", { class: "ausente-linha" }, h("strong", {}, dataLocal(dia)), ` · ${itens.join(", ")}`)),
      ),
    );
  }
  return nos;
}

export const dataIso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// Datas do dia do aparelho. Perto da meia-noite, o aparelho e a loja podem estar em dias diferentes.
export function periodoDatas(nome, hoje = new Date()) {
  let ini;
  if (nome === "hoje") ini = new Date(hoje);
  else if (nome === "7") {
    ini = new Date(hoje);
    ini.setDate(ini.getDate() - 6);
  } else ini = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
  return { data_ini: dataIso(ini), data_fim: dataIso(hoje) };
}

// Agrupa pares por dia local (data da entrada) e mantem a ordem.
export function agruparPorDia(pares) {
  const grupos = new Map();
  for (const p of pares) {
    const dia = dataLocal(p.entrada.ts_local);
    if (!grupos.has(dia)) grupos.set(dia, []);
    grupos.get(dia).push(p);
  }
  return grupos;
}

export async function copiar(texto) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(texto);
    return true;
  }
  const area = h("textarea", { style: "position:fixed;opacity:0" }, texto);
  document.body.append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  return ok;
}
