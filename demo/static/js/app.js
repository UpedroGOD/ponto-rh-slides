// Entrada da tela do funcionario: login, abas e troca de sessao.

import { api, aoSessaoExpirar, clearToken, getToken, setToken, ApiError } from "./api.js";
import { carregarHorarioHoje, iniciarBatida, iniciarVigia, pararVigia, resetarBatida } from "./ponto.js";
import { carregarEspelho } from "./espelho.js";
import { iniciarRelogio, pararRelogio } from "./relogio.js";
import { iniciarTema } from "./tema.js";

const $ = (id) => document.getElementById(id);
let periodo = "hoje";

function mostrarTela(logado) {
  $("login").hidden = logado;
  $("app").hidden = !logado;
  $("sair").hidden = !logado;
}

function erroLogin(texto) {
  $("login-erro").textContent = texto;
  $("login-erro").hidden = !texto;
}

function sair(mensagem = "") {
  pararRelogio();
  clearToken();
  resetarBatida();
  mostrarTela(false);
  erroLogin(mensagem);
}

function selecionarAba(nome) {
  for (const b of document.querySelectorAll("[data-aba]")) {
    const ativa = b.dataset.aba === nome;
    b.setAttribute("aria-selected", String(ativa));
  }
  $("painel-bater").hidden = nome !== "bater";
  $("painel-espelho").hidden = nome !== "espelho";
  if (nome === "espelho") atualizarEspelho();
}

async function atualizarEspelho() {
  try {
    await carregarEspelho(periodo);
  } catch (e) {
    $("espelho-status").textContent = e.message;
  }
}

function iniciar() {
  mostrarTela(true);
  iniciarRelogio();
  iniciarVigia();
  carregarHorarioHoje();
  erroLogin("");
  selecionarAba("bater");
}

aoSessaoExpirar(() => sair("Sessão expirou. Entre de novo."));

$("form-login").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  erroLogin("");
  try {
    const r = await api("/auth/login", {
      method: "POST",
      auth: false,
      body: { email: f.get("email"), password: f.get("password") },
    });
    setToken(r.access_token);
    ev.target.reset();
    iniciar();
  } catch (e) {
    erroLogin(e instanceof ApiError ? e.message : "Não foi possível entrar.");
  }
});

$("sair").addEventListener("click", () => sair());

for (const b of document.querySelectorAll("[data-aba]")) {
  b.addEventListener("click", () => selecionarAba(b.dataset.aba));
}

for (const b of document.querySelectorAll("[data-periodo]")) {
  b.addEventListener("click", () => {
    periodo = b.dataset.periodo;
    for (const o of document.querySelectorAll("[data-periodo]")) {
      o.setAttribute("aria-pressed", String(o === b));
    }
    atualizarEspelho();
  });
}

// Em segundo plano a vigilia de GPS para (bateria e sinal velho). Ao voltar, recomeca do zero: o botao so libera com sinal novo.
document.addEventListener("visibilitychange", () => {
  if (!getToken()) return;
  if (document.visibilityState === "hidden") pararVigia();
  else iniciarVigia();
});

iniciarTema();
iniciarBatida({ aoSessaoExpirada: () => sair("Sessão expirou. Entre de novo.") });

if (getToken()) iniciar();
else mostrarTela(false);
