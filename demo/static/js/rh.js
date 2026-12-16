// Painel do RH: login, decisao de justificativas, espelho por funcionario, integridade e CSV.

import { api, aoSessaoExpirar, baixar, clearToken, getToken, setToken, ApiError } from "./api.js";
import { agruparPorDia, blocoDeHorario, chipsDeHorario, copiar, dataIso, dataLocal, fmtDistancia, h, horaLocal } from "./util.js";
import { iniciarTema } from "./tema.js";

iniciarTema();

const $ = (id) => document.getElementById(id);

function mostrarTela(logado) {
  $("login").hidden = logado;
  $("painel").hidden = !logado;
  $("sair").hidden = !logado;
}

function sair(msg = "") {
  clearToken();
  mostrarTela(false);
  $("login-erro").textContent = msg;
  $("login-erro").hidden = !msg;
}

// --- Justificativas pendentes ---
async function carregarPendentes() {
  const lista = $("pend-lista");
  $("pend-status").textContent = "Carregando…";
  try {
    const itens = await api("/rh/justificativas?status=pendente");
    lista.replaceChildren();
    $("pend-status").textContent = itens.length ? "" : "Nenhuma justificativa pendente.";
    for (const j of itens) lista.append(cartaoJustificativa(j));
  } catch (e) {
    $("pend-status").textContent = e.message;
  }
}

function cartaoJustificativa(j) {
  const botoes = h("div", { class: "acoes" });
  const decidir = async (aprovar) => {
    for (const b of botoes.querySelectorAll("button")) b.disabled = true;
    try {
      await api(`/rh/justificativas/${j.id}`, { method: "POST", body: { aprovar } });
      await carregarPendentes();
    } catch (e) {
      $("pend-status").textContent = e.message;
      for (const b of botoes.querySelectorAll("button")) b.disabled = false;
    }
  };
  botoes.append(
    h("button", { class: "aprovar", type: "button", onclick: () => decidir(true) }, "Aprovar"),
    h("button", { class: "recusar", type: "button", onclick: () => decidir(false) }, "Recusar"),
  );
  return h(
    "article",
    { class: "item" },
    h(
      "div",
      { class: "item-cabeca" },
      h("strong", {}, j.nome),
      h("span", { class: "chip alerta" }, `${dataLocal(j.ts_local)} ${horaLocal(j.ts_local)} · ${fmtDistancia(j.distancia_m)} da loja`),
    ),
    h("p", {}, j.texto),
    j.batida_dentro_apos
      ? h("p", { class: "chip erro" }, `já bateu dentro às ${horaLocal(j.batida_dentro_apos)}. Aprovar cria um ajuste e duplica o ponto.`)
      : null,
    botoes,
  );
}

// --- Espelho por funcionario ---
async function carregarFuncionarios() {
  const lista = await api("/rh/funcionarios");
  for (const select of document.querySelectorAll("#form-espelho select, #form-manual select")) {
    select.replaceChildren(...lista.map((f) => h("option", { value: f.id }, f.nome)));
  }
}

// --- Horarios (somente leitura: carregados no servidor, nunca editados por aqui) ---
const DIAS_SEMANA = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

async function carregarHorarios() {
  const box = $("hor-lista");
  try {
    const lista = await api("/rh/horarios");
    box.replaceChildren(
      ...lista.map((f) => {
        const v = f.versoes[f.versoes.length - 1]; // a mais recente
        if (!v) return h("article", { class: "item" }, h("strong", {}, f.nome), h("p", { class: "vazio" }, "Sem horário cadastrado."));
        return h(
          "article",
          { class: "item" },
          h("div", { class: "item-cabeca" }, h("strong", {}, f.nome), h("span", { class: "chip" }, `desde ${dataLocal(v.vigencia)} · tolerância ${v.tolerancia_min} min`)),
          ...v.dias.map((d) =>
            h(
              "p",
              { class: "ancora" },
              d.folga
                ? `${DIAS_SEMANA[d.dia]}: folga`
                : `${DIAS_SEMANA[d.dia]}: ${d.entrada} às ${d.saida}${d.intervalo_ini ? ` · intervalo ${d.intervalo_ini} às ${d.intervalo_fim}` : ""}`,
            ),
          ),
          f.versoes.length > 1 ? h("p", { class: "vazio" }, `${f.versoes.length} versões no histórico.`) : null,
        );
      }),
    );
  } catch (e) {
    box.replaceChildren(h("p", { class: "erro" }, e.message));
  }
}

// --- Ajustes do RH (nao sao batidas: nao recebem NSR) ---
async function carregarLancamentos() {
  const box = $("man-lista");
  try {
    const itens = await api("/rh/ajustes");
    box.replaceChildren(
      ...(itens.length
        ? itens.map((l) =>
            h(
              "article",
              { class: "item" },
              h("div", { class: "item-cabeca" }, h("strong", {}, l.funcionario), h("span", { class: "chip alerta" }, `${dataLocal(l.ts_local)} ${horaLocal(l.ts_local)}`)),
              h("p", {}, l.motivo),
              h("p", { class: "ancora" }, `Ajuste ${l.id} · ${l.origem === "justificativa" ? "justificativa aprovada por" : "lançado por"} ${l.lancado_por}`),
            ),
          )
        : [h("p", { class: "vazio" }, "Nenhum ajuste ainda.")]),
    );
  } catch (e) {
    box.replaceChildren(h("p", { class: "erro" }, e.message));
  }
}

// Um ponto manual perto de uma batida real duplica o ponto e desloca os pares do turno, e nao da para apagar: avisar antes.
async function avisoDeDuplicidade(funcionarioId, tsLocal) {
  try {
    const meioDia = new Date(`${tsLocal.slice(0, 10)}T12:00`);
    const q = new URLSearchParams({
      funcionario_id: funcionarioId,
      data_ini: dataIso(new Date(meioDia.getTime() - 86400000)),
      data_fim: dataIso(new Date(meioDia.getTime() + 86400000)),
    });
    const r = await api(`/rh/marcacoes?${q}`);
    const alvo = Date.parse(tsLocal);
    const perto = r.marcacoes.find((m) => Math.abs(Date.parse(m.ts_local.slice(0, 16)) - alvo) <= 30 * 60000);
    return perto ? `\n\nAtenção: já existe registro às ${horaLocal(perto.ts_local)}. Lançar duplica o ponto e pode errar o par entrada/saída desse turno.` : "";
  } catch {
    return ""; // a checagem e so um aviso: falha dela nao impede o lancamento
  }
}

$("form-manual").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  const nome = ev.target.querySelector("select").selectedOptions[0]?.textContent ?? "";
  const quando = String(f.get("ts_local")).replace("T", " às ");
  // O ajuste entra numa cadeia que nao pode ser apagada: confirmar antes.
  const duplicidade = await avisoDeDuplicidade(f.get("funcionario"), String(f.get("ts_local")));
  if (!confirm(`Lançar ajuste de ponto para ${nome} em ${quando}? Isso fica registrado com o seu nome e não pode ser desfeito.${duplicidade}`)) return;
  const botao = ev.target.querySelector("button[type=submit]");
  botao.disabled = true;
  $("man-status").textContent = "Lançando…";
  try {
    const r = await api("/rh/ajustes", {
      method: "POST",
      body: { funcionario_id: Number(f.get("funcionario")), ts_local: f.get("ts_local"), motivo: String(f.get("motivo")).trim() },
    });
    $("man-status").textContent = `Ajuste ${r.ajuste_id} registrado.`;
    ev.target.elements.motivo.value = "";
    await carregarLancamentos();
  } catch (e) {
    $("man-status").textContent = e.message;
  } finally {
    botao.disabled = false;
  }
});

$("form-espelho").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  $("esp-status").textContent = "Carregando…";
  try {
    const q = new URLSearchParams({
      funcionario_id: f.get("funcionario"),
      data_ini: f.get("data_ini"),
      data_fim: f.get("data_fim"),
    });
    const dados = await api(`/rh/marcacoes?${q}`);
    const lista = $("esp-lista");
    lista.replaceChildren(...blocoDeHorario(dados));
    $("esp-status").textContent = dados.pares.length ? "" : "Nenhuma batida no período.";
    for (const [dia, pares] of agruparPorDia(dados.pares)) {
      lista.append(
        h(
          "section",
          { class: "dia" },
          h("h2", { class: "dia-titulo" }, dia),
          ...pares.map((p) =>
            h(
              "div",
              { class: "par" },
              h("span", { class: "hora" }, horaLocal(p.entrada.ts_local)),
              h("span", { class: "seta", "aria-hidden": "true" }, "→"),
              h("span", { class: "hora" }, p.saida ? horaLocal(p.saida.ts_local) : "—"),
              p.entrada.justificativa_id || p.saida?.justificativa_id ? h("span", { class: "chip alerta" }, "justificada") : null,
              p.entrada.manual || p.saida?.manual ? h("span", { class: "chip alerta" }, "ajuste do RH") : null,
              ...chipsDeHorario(p),
              !p.saida ? h("span", { class: "chip erro" }, "sem saída") : null,
              chipFoto(p.entrada, "foto entrada"),
              p.saida ? chipFoto(p.saida, "foto saída") : null,
            ),
          ),
        ),
      );
    }
  } catch (e) {
    $("esp-status").textContent = e.message;
  }
});

// --- Foto da batida ---
function chipFoto(m, rotulo) {
  if (m.tipo !== "marcacao") return null;
  if (m.foto === "sem_foto") return h("span", { class: "chip erro" }, `${rotulo}: sem foto`);
  if (m.foto === "expirada") return h("span", { class: "chip" }, `${rotulo}: expirada`);
  return h("button", { class: "chip ok chip-botao", type: "button", onclick: () => abrirFoto(m, rotulo) }, rotulo);
}

async function abrirFoto(m, rotulo) {
  try {
    const r = await fetch(`/rh/fotos/${m.nsr}`, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!r.ok) throw new Error("A foto não está mais disponível.");
    const url = URL.createObjectURL(await r.blob());
    const d = h("dialog", { class: "foto-dialogo" },
      h("img", { src: url, alt: `${rotulo} da marcação ${m.nsr}` }),
      h("p", { class: "relogio-nota" }, `NSR ${m.nsr} · ${m.ts_local.replace("T", " ").slice(0, 16)}`),
      h("button", { class: "ghost", type: "button", onclick: () => d.close() }, "Fechar"));
    d.addEventListener("close", () => { URL.revokeObjectURL(url); d.remove(); });
    document.body.append(d);
    d.showModal();
  } catch (e) {
    $("esp-status").textContent = e.message;
  }
}

// --- Integridade ---
$("verificar").addEventListener("click", async () => {
  const box = $("int-resultado");
  box.replaceChildren(h("p", { class: "estado" }, "Verificando…"));
  try {
    const r = await api("/rh/integridade");
    const copiarAncora = async (ev) => {
      const ok = await copiar(
        `Âncora marcações: NSR ${r.ultimo_nsr} · ${r.ultimo_hmac ?? "—"}\nÂncora ajustes: nº ${r.ultimo_ajuste} · ${r.ultimo_ajuste_hmac ?? "—"}\nÂncora horários: linha ${r.ultimo_horario} · ${r.ultimo_horario_hmac ?? "—"}`,
      );
      ev.target.textContent = ok ? "Âncoras copiadas" : "Não consegui copiar";
    };
    box.replaceChildren(
      h("p", { class: r.ok ? "ok-texto" : "erro" }, r.ok ? "As três cadeias estão íntegras." : "Problemas encontrados:"),
      ...r.problemas.map((p) => h("p", { class: "erro" }, p)),
      h("p", { class: "estado" }, `Marcações (NSR): ${r.total} · Ajustes do RH: ${r.total_ajustes}`),
      h("p", { class: "ancora" }, `Marcações, NSR ${r.ultimo_nsr}: ${r.ultimo_hmac ?? "—"}`),
      h("p", { class: "ancora" }, `Ajustes, nº ${r.ultimo_ajuste}: ${r.ultimo_ajuste_hmac ?? "—"}`),
      h("p", { class: "ancora" }, `Horários, linha ${r.ultimo_horario}: ${r.ultimo_horario_hmac ?? "—"}`),
      h("button", { class: "ghost", type: "button", onclick: copiarAncora, disabled: !r.ultimo_hmac && !r.ultimo_ajuste_hmac && !r.ultimo_horario_hmac }, "Copiar âncoras"),
    );
  } catch (e) {
    box.replaceChildren(h("p", { class: "erro" }, e.message));
  }
});

// --- CSV ---
$("form-csv").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  const erro = $("csv-erro");
  erro.hidden = true;
  try {
    const q = new URLSearchParams({ data_ini: f.get("data_ini"), data_fim: f.get("data_fim") });
    await baixar(`/rh/export.csv?${q}`, `marcacoes_${f.get("data_ini")}_${f.get("data_fim")}.csv`);
  } catch (e) {
    erro.textContent = e.message;
    erro.hidden = false;
  }
});

$("baixar-ajustes").addEventListener("click", async () => {
  const f = new FormData($("form-csv"));
  const erro = $("csv-erro");
  erro.hidden = true;
  try {
    const q = new URLSearchParams({ data_ini: f.get("data_ini"), data_fim: f.get("data_fim") });
    await baixar(`/rh/ajustes.csv?${q}`, `ajustes_${f.get("data_ini")}_${f.get("data_fim")}.csv`);
  } catch (e) {
    erro.textContent = e.message;
    erro.hidden = false;
  }
});

$("recarregar-pend").addEventListener("click", carregarPendentes);

// --- Sessao ---
async function iniciar() {
  try {
    await carregarFuncionarios(); // so o RH consegue listar: 403 para funcionario
    mostrarTela(true);
    carregarPendentes();
    carregarLancamentos();
    carregarHorarios();
  } catch (e) {
    clearToken();
    mostrarTela(false);
    $("login-erro").textContent =
      e instanceof ApiError && e.status === 403 ? "Esta conta não tem acesso ao painel do RH." : e.message;
    $("login-erro").hidden = false;
  }
}

$("form-login").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  $("login-erro").hidden = true;
  try {
    const r = await api("/auth/login", { method: "POST", auth: false, body: { email: f.get("email"), password: f.get("password") } });
    setToken(r.access_token);
    ev.target.reset();
    await iniciar();
  } catch (e) {
    $("login-erro").textContent = e.message;
    $("login-erro").hidden = false;
  }
});

$("sair").addEventListener("click", () => sair());
aoSessaoExpirar(() => sair("Sessão expirou. Entre de novo."));

const hoje = new Date();
const inicioMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
for (const form of ["#form-espelho", "#form-csv"]) {
  document.querySelector(`${form} [name=data_ini]`).value = dataIso(inicioMes);
  document.querySelector(`${form} [name=data_fim]`).value = dataIso(hoje);
}

if (getToken()) iniciar();
else mostrarTela(false);
