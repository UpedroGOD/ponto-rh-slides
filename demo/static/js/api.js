// Cliente da API: token em sessionStorage (some ao fechar a aba), erros padronizados.

const TOKEN_KEY = "ponto.token";
let aoExpirar = () => {};

export const getToken = () => sessionStorage.getItem(TOKEN_KEY);
export const setToken = (t) => sessionStorage.setItem(TOKEN_KEY, t);
export const clearToken = () => sessionStorage.removeItem(TOKEN_KEY);
export const aoSessaoExpirar = (fn) => {
  aoExpirar = fn;
};

// Hora do servidor: o cabecalho Date de cada resposta calibra o relogio da tela (precisao de cerca de 1 s).
let desvioServidorMs = 0;
export const agoraServidor = () => Date.now() + desvioServidorMs;

export class ApiError extends Error {
  constructor(status, detail) {
    super(mensagemDe(status, detail));
    this.status = status;
    this.detail = detail;
  }
}

function mensagemDe(status, detail) {
  if (status === 0) return "Sem conexão com o servidor.";
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object" && detail.motivo === "fora_da_area") return "Você está fora da área da loja.";
  if (Array.isArray(detail)) return "Dados inválidos. Confira os campos.";
  return `Erro ${status}.`;
}

export async function api(path, { method = "GET", body, auth = true } = {}) {
  const headers = {};
  const cru = body instanceof Blob; // foto: vai como veio, sem JSON
  if (body !== undefined) headers["Content-Type"] = cru ? body.type : "application/json";
  if (auth && getToken()) headers.Authorization = `Bearer ${getToken()}`;

  let r;
  try {
    r = await fetch(path, { method, headers, body: body === undefined ? undefined : cru ? body : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, null);
  }
  const dataServidor = Date.parse(r.headers.get("date") ?? "");
  if (!Number.isNaN(dataServidor)) {
    // O cabecalho Date tem resolucao de 1 s: so recalibra quando a diferenca passa disso, para os segundos nao voltarem.
    const novo = dataServidor - Date.now();
    if (Math.abs(novo - desvioServidorMs) > 1500) desvioServidorMs = novo;
  }
  if (r.status === 401 && auth) {
    clearToken();
    aoExpirar();
  }
  const tipo = r.headers.get("content-type") || "";
  const dados = tipo.includes("json") ? await r.json() : await r.text();
  if (!r.ok) throw new ApiError(r.status, dados?.detail ?? null);
  return dados;
}

// Baixa arquivo protegido por token (CSV): fetch com cabecalho, depois link com blob.
export async function baixar(path, nomeArquivo) {
  const r = await fetch(path, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!r.ok) {
    const dados = await r.json().catch(() => ({}));
    throw new ApiError(r.status, dados.detail ?? null);
  }
  const url = URL.createObjectURL(await r.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: nomeArquivo });
  a.click();
  URL.revokeObjectURL(url);
}
