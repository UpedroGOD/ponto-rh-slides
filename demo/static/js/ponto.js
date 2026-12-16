// Fluxo de bater ponto. Duas camadas:
// 1) Vigilia de localizacao: o botao so libera quando o GPS confirma que a pessoa esta na loja.
// 2) Batida: GPS fresco, envio, recibo, animacao e vibracao. O servidor continua sendo a autoridade.

import { api, ApiError } from "./api.js";
import { NOMES_ROTULO, copiar, distanciaM, fmtDistancia, h, hexAleatorio } from "./util.js";

const $ = (id) => document.getElementById(id);
const DISPOSITIVO_KEY = "ponto.dispositivo";
const PRECISAO_ALERTA_M = 50; // acima disso avisa; a decisao usa so a distancia
const MARGEM_SAIDA_M = 15; // libera em raio; so volta a travar depois de raio + margem (evita piscar na borda)

const ESTADOS = {
  pronto: { rotulo: "Bater ponto", trava: false },
  "buscando-local": { rotulo: "Buscando…", trava: true },
  longe: { rotulo: "Fora da loja", trava: true },
  "sem-local": { rotulo: "Sem GPS", trava: true },
  gps: { rotulo: "Buscando…", trava: true },
  enviando: { rotulo: "Enviando…", trava: true },
  dentro: { rotulo: "Registrado", trava: false },
  erro: { rotulo: "Tentar de novo", trava: false },
};
// Durante estes estados a vigilia nao troca a tela: a batida esta em andamento ou mostrando o resultado.
const ESTADOS_DE_BATIDA = new Set(["gps", "enviando", "dentro", "erro"]);

class ErroGps extends Error {}

// So reforco: o recibo e o texto continuam na tela. Android permite; o iPhone ignora.
const vibrar = (padrao) => navigator.vibrate?.(padrao);

let ocupado = false;
let ultimoSucesso = 0; // ms da ultima batida aceita nesta pagina
let timerReset = 0; // devolve a tela ao estado da vigilia depois do sucesso ou de um erro
let aoSessao = () => {};

// Vigilia
let loja = null; // { lat, lon, raio_m }
let idVigia = null;
let geracao = 0; // invalida respostas atrasadas depois de sair do app
let naLoja = null; // null = ainda sem sinal; true/false depois do primeiro ponto
let distancia = 0;
let precisao = 0;
let acabouDeChegar = false;

export function dispositivoId() {
  let id = localStorage.getItem(DISPOSITIVO_KEY);
  if (!id) {
    id = `web-${hexAleatorio(12)}`; // so letras, numeros e hifen: o servidor valida esse formato
    localStorage.setItem(DISPOSITIVO_KEY, id);
  }
  return id;
}

const MSG_SEM_HTTPS = "O GPS só funciona no endereço seguro (HTTPS). Abra o link do sistema pelo endereço seguro.";

function mensagemGps(e) {
  if (e.code === 1) return "Permita o acesso à localização para bater o ponto.";
  if (e.code === 3) return "A localização demorou demais. Tente em um lugar mais aberto.";
  return "Não consegui obter sua localização. Tente de novo.";
}

// GPS fresco no momento do toque. Traduz o erro do navegador em uma frase que o funcionario entende.
export function obterPosicao() {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext) return reject(new ErroGps(MSG_SEM_HTTPS));
    if (!navigator.geolocation) return reject(new ErroGps("Este navegador não fornece localização."));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, precisao_m: p.coords.accuracy }),
      (e) => reject(new ErroGps(mensagemGps(e))),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

function setEstado(nome, texto = "") {
  const e = ESTADOS[nome];
  const b = $("bater");
  $("palco").dataset.estado = nome; // o CSS desenha o anel e o botao conforme o estado
  $("bater-rotulo").textContent = e.rotulo;
  // So troca o texto quando ele muda: a regiao e aria-live e o leitor de tela nao pode reanunciar a cada ponto de GPS.
  if ($("estado-texto").textContent !== texto) $("estado-texto").textContent = texto;
  $("distancia-texto").textContent = ""; // a distancia fica fora da regiao ao vivo (muda a cada metro)
  b.disabled = e.trava;
  b.setAttribute("aria-busy", String(nome === "gps" || nome === "enviando" || nome === "buscando-local"));
}

function aviso(texto) {
  const box = $("aviso-contexto");
  box.textContent = texto;
  box.hidden = !texto;
}

// Horario de hoje, vindo do servidor (somente leitura): nao da para alterar pelo app.
export async function carregarHorarioHoje() {
  const el = $("horario-hoje");
  try {
    const d = await api("/horario/hoje");
    if (d.situacao === "sem_horario") {
      el.textContent = "Seu horário ainda não foi cadastrado.";
    } else if (d.situacao === "folga") {
      el.textContent = "Hoje é a sua folga.";
    } else {
      const por = (r) => d.esperados.find((e) => e.rotulo === r)?.hora;
      const intervalo = por("saida_intervalo") && por("volta_intervalo") ? ` · intervalo ${por("saida_intervalo")} às ${por("volta_intervalo")}` : "";
      const prox = d.proximo ? ` · próxima batida: ${d.proximo.nome} às ${d.proximo.hora}` : " · sem mais batidas esperadas hoje";
      // O que ja venceu sem registro fica visivel para o funcionario: ele sabe o que o RH vai ver.
      const faltou = d.sem_batida?.length ? ` · sem registro: ${d.sem_batida.map((a) => `${a.nome} ${a.esperado}`).join(", ")}` : "";
      el.textContent = `Seu horário hoje: ${por("entrada")} às ${por("saida")}${intervalo}${prox}${faltou}`;
    }
  } catch {
    el.textContent = ""; // o aviso de horario nao pode atrapalhar bater o ponto
  }
}

// Aviso depois da batida: antes ou depois do horario e erro, mas o ponto SEMPRE e registrado.
function mostrarSituacao(hr) {
  const el = $("situacao-batida");
  if (!hr || hr.situacao === "sem_horario") {
    el.hidden = true;
    return;
  }
  const nome = NOMES_ROTULO[hr.rotulo] ?? "batida";
  const n = hr.diferenca_min == null ? 0 : Math.abs(hr.diferenca_min);
  const irregular = hr.situacao !== "no_horario";
  const texto = {
    no_horario: `No horário: ${nome}.`,
    antecipada: `Batida antecipada: ${nome} ${n} min antes do horário (${hr.esperado}).`,
    atrasada: `Batida atrasada: ${nome} ${n} min depois do horário (${hr.esperado}).`,
    fora_de_escala: "Batida fora da sua escala de hoje.",
  }[hr.situacao];
  el.textContent = irregular ? `${texto} O ponto foi registrado mesmo assim e o RH vê a diferença.` : texto;
  el.className = `situacao ${irregular ? "alerta" : "ok"}`;
  el.hidden = false;
}

// Mostra na tela o que a vigilia sabe agora (sem mexer numa batida em andamento).
function aplicarPresenca() {
  if (ocupado || ESTADOS_DE_BATIDA.has($("palco").dataset.estado)) return;
  if (naLoja === null) return;
  if (naLoja) {
    setEstado("pronto", acabouDeChegar ? "Você chegou à loja. Botão liberado." : "Você está na loja. Toque para bater o ponto.");
  } else {
    setEstado("longe", "Você está fora da loja. Vá até a loja para liberar o botão.");
    $("distancia-texto").textContent = `Distância da loja: ${fmtDistancia(distancia)}`;
  }
  aviso(precisao > PRECISAO_ALERTA_M ? `Sinal de GPS fraco (precisão de ${Math.round(precisao)} m). Se o botão não liberar, vá para um lugar aberto.` : "");
}

function semLocalizacao(texto) {
  naLoja = null;
  if (ocupado || ESTADOS_DE_BATIDA.has($("palco").dataset.estado)) return;
  setEstado("sem-local", texto);
}

function aoPosicao(p) {
  const d = distanciaM(p.coords.latitude, p.coords.longitude, loja.lat, loja.lon);
  const antes = naLoja;
  // Histerese: libera em raio; so trava de novo depois de raio + margem.
  naLoja = antes ? d <= loja.raio_m + MARGEM_SAIDA_M : d <= loja.raio_m;
  distancia = d;
  precisao = p.coords.accuracy;
  if (naLoja && antes === false) {
    acabouDeChegar = true;
    vibrar([25]);
    const palco = $("palco");
    palco.classList.add("chegou");
    setTimeout(() => palco.classList.remove("chegou"), 1200);
    // O aviso de chegada some depois de alguns segundos; a pessoa continua na loja com o botao liberado.
    setTimeout(() => {
      acabouDeChegar = false;
      aplicarPresenca();
    }, 6000);
  } else if (!naLoja) {
    acabouDeChegar = false;
  }
  aplicarPresenca();
}

function aoErroPosicao(e) {
  // Falha passageira com sinal ja conhecido: mantem o ultimo estado. Permissao negada sempre trava.
  if (naLoja !== null && e.code !== 1) return;
  semLocalizacao(mensagemGps(e));
}

export async function iniciarVigia() {
  pararVigia();
  const minha = ++geracao;
  naLoja = null;
  acabouDeChegar = false;
  // Nao apaga o resultado de uma batida que acabou de acontecer (sucesso ou erro na tela).
  if (!ESTADOS_DE_BATIDA.has($("palco").dataset.estado)) setEstado("buscando-local", "Buscando sua localização…");
  if (!window.isSecureContext) return semLocalizacao(MSG_SEM_HTTPS);
  if (!navigator.geolocation) return semLocalizacao("Este navegador não fornece localização.");
  try {
    loja = await api("/loja");
  } catch (e) {
    if (minha === geracao) semLocalizacao(`Não consegui carregar os dados da loja. ${e.message}`);
    return;
  }
  if (minha !== geracao) return;
  idVigia = navigator.geolocation.watchPosition(aoPosicao, aoErroPosicao, {
    enableHighAccuracy: true,
    maximumAge: 5000,
    timeout: 20000,
  });
}

export function pararVigia() {
  geracao += 1;
  if (idVigia !== null) navigator.geolocation?.clearWatch(idVigia);
  idVigia = null;
}

function mostrarRecibo(r) {
  const box = $("recibo");
  const hora = new Date(r.ts_utc).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "medium" });
  const texto = `Ponto NSR ${r.nsr} · ${hora} · ${r.hmac}`;
  box.replaceChildren(
    h("p", { class: "recibo-titulo" }, "Recibo"),
    h("dl", {}, h("dt", {}, "NSR"), h("dd", {}, String(r.nsr)), h("dt", {}, "Hora"), h("dd", {}, hora), h("dt", {}, "Comprovante"), h("dd", { class: "mono" }, `${r.hmac.slice(0, 16)}…`)),
    h(
      "button",
      {
        class: "ghost",
        type: "button",
        onclick: async (ev) => {
          const ok = await copiar(texto);
          ev.target.textContent = ok ? "Recibo copiado" : "Não consegui copiar";
        },
      },
      "Copiar recibo",
    ),
  );
  box.hidden = false;
}

function esconderRecibo() {
  $("recibo").hidden = true;
  $("recibo").replaceChildren();
}

// Depois do resultado (sucesso ou erro), a tela volta a refletir a vigilia.
function voltarParaVigilia(depoisMs) {
  clearTimeout(timerReset);
  timerReset = setTimeout(() => {
    acabouDeChegar = false;
    const estado = $("palco").dataset.estado;
    if (estado !== "dentro" && estado !== "erro") return;
    setEstado("buscando-local", "Buscando sua localização…"); // solta a protecao da batida
    aplicarPresenca(); // se ja ha sinal, troca para pronto ou longe
  }, depoisMs);
}

// Selfie da batida (evidencia para o RH). Qualquer falha devolve null: a batida nunca depende da foto.
async function tirarFoto() {
  if (!navigator.mediaDevices?.getUserMedia) return null;
  let stream = null;
  try {
    const pedido = navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 } }, audio: false });
    // Se estourar o tempo, a camera que abrir depois e fechada para nao ficar ligada.
    stream = await Promise.race([
      pedido,
      new Promise((_, no) => setTimeout(() => {
        pedido.then((s) => s.getTracks().forEach((t) => t.stop()), () => {});
        no(new Error("tempo"));
      }, 10000)),
    ]);
    const v = Object.assign(document.createElement("video"), { muted: true, playsInline: true, srcObject: stream });
    await v.play();
    await new Promise((ok) => setTimeout(ok, 500)); // os primeiros quadros saem escuros (exposicao)
    if (!v.videoWidth) return null;
    const esc = Math.min(1, 640 / v.videoWidth);
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(v.videoWidth * esc), height: Math.round(v.videoHeight * esc) });
    c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.7));
  } catch {
    return null;
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
  }
}

export async function bater() {
  if (ocupado) return;
  // Guarda no cliente: bater de novo logo apos um sucesso gera batida duplicada no espelho.
  // A regra de negocio (bloquear no servidor) e do RH/juridico; aqui so se pede confirmacao.
  if (ultimoSucesso && Date.now() - ultimoSucesso < 2 * 60 * 1000) {
    if (!confirm("Você bateu o ponto há menos de 2 minutos. Bater de novo mesmo assim?")) return;
  }
  clearTimeout(timerReset);
  ocupado = true;
  esconderRecibo();
  $("situacao-batida").hidden = true;
  aviso("");
  try {
    setEstado("gps", "Confirmando sua localização…");
    let pos;
    try {
      pos = await obterPosicao();
    } catch (e) {
      setEstado("erro", e.message);
      voltarParaVigilia(8000);
      return;
    }
    if (pos.precisao_m > PRECISAO_ALERTA_M) {
      aviso(`Sinal de GPS fraco (precisão de ${Math.round(pos.precisao_m)} m). A batida será registrada normalmente.`);
    }
    setEstado("gps", "Tirando a foto…");
    const foto = await tirarFoto();
    setEstado("enviando", "Registrando…");
    const r = await api("/marcacoes", {
      method: "POST",
      body: { lat: pos.lat, lon: pos.lon, precisao_m: pos.precisao_m, dispositivo_id: dispositivoId() },
    });
    mostrarRecibo(r);
    let enviouFoto = false;
    if (foto) {
      try {
        await api(`/marcacoes/${r.nsr}/foto`, { method: "POST", body: foto });
        enviouFoto = true;
      } catch { /* a batida ja esta gravada: segue sem foto */ }
    }
    if (!enviouFoto) aviso("Batida registrada sem foto. O RH verá essa marca.");
    ultimoSucesso = Date.now();
    vibrar([30, 40, 30]);
    setEstado("dentro", "Ponto registrado. Guarde o recibo.");
    mostrarSituacao(r.horario);
    carregarHorarioHoje();
    voltarParaVigilia(7000);
  } catch (e) {
    if (e instanceof ApiError && e.status === 403 && e.detail?.motivo === "fora_da_area") {
      // O servidor discordou da vigilia (a pessoa saiu entre a checagem e o toque): trava e explica.
      naLoja = false;
      distancia = e.detail.distancia_m;
      acabouDeChegar = false;
      setEstado("longe", "Você está fora da loja. Vá até a loja para liberar o botão.");
      $("distancia-texto").textContent = `Distância da loja: ${fmtDistancia(distancia)}`;
      vibrar([90]);
    } else if (e instanceof ApiError && e.status === 401) {
      aoSessao();
    } else if (e instanceof ApiError && e.status === 0) {
      // A batida pode ter sido gravada antes da queda de conexao: nao incentivar a repetir sem conferir.
      setEstado("erro", "Sem conexão. Confira o espelho antes de tentar de novo: a batida pode ter sido gravada.");
      voltarParaVigilia(8000);
    } else {
      setEstado("erro", e.message);
      voltarParaVigilia(8000);
    }
  } finally {
    ocupado = false;
  }
}

// Liga os eventos uma vez. aoSessaoExpirada e chamado quando o token nao vale mais.
export function iniciarBatida({ aoSessaoExpirada }) {
  aoSessao = aoSessaoExpirada;
  $("bater").addEventListener("click", bater);
  setEstado("buscando-local");
}

export function resetarBatida() {
  pararVigia();
  clearTimeout(timerReset);
  ocupado = false;
  ultimoSucesso = 0;
  naLoja = null;
  acabouDeChegar = false;
  esconderRecibo();
  $("situacao-batida").hidden = true;
  $("horario-hoje").textContent = "";
  aviso("");
  setEstado("buscando-local");
}
