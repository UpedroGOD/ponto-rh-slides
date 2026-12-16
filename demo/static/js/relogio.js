// Relogio da tela de bater ponto: hora da loja, segundos e um anel que varre o minuto.

import { agoraServidor } from "./api.js";

// shortcut: fuso da loja fixo em Sao Paulo; mover para configuracao se houver lojas em outros fusos.
const FUSO = "America/Sao_Paulo";
const formatoHora = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const formatoDia = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, weekday: "long", day: "numeric", month: "long" });
const $ = (id) => document.getElementById(id);

let ativo = false;
let quadro = 0;
let ultimaChave = "";

function desenhar() {
  if (!ativo) return;
  const ms = agoraServidor();
  const p = {};
  for (const parte of formatoHora.formatToParts(ms)) p[parte.type] = parte.value;

  const chave = `${p.hour}:${p.minute}:${p.second}`;
  if (chave !== ultimaChave) {
    ultimaChave = chave;
    $("hhmm").textContent = `${p.hour}:${p.minute}`;
    $("ss").textContent = p.second;
    $("data-hoje").textContent = formatoDia.format(ms);
  }
  // Anel suave quadro a quadro; com movimento reduzido, avanca em degraus de 1 s.
  const reduzido = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const segundos = Number(p.second) + (reduzido ? 0 : (ms % 1000) / 1000);
  $("anel-min").style.strokeDashoffset = String(100 - (segundos / 60) * 100);
  quadro = requestAnimationFrame(desenhar);
}

export function iniciarRelogio() {
  if (ativo) return;
  ativo = true;
  quadro = requestAnimationFrame(desenhar);
}

export function pararRelogio() {
  ativo = false;
  cancelAnimationFrame(quadro);
}
