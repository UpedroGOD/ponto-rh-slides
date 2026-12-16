// Dois temas: claro (editorial) e escuro. Segue o sistema ate a pessoa escolher; a escolha fica salva no aparelho.
// O atributo data-tema ja e definido por um script no <head>, antes da pintura, para a tela nao piscar.

const CHAVE = "ponto.tema";
const COR_DA_BARRA = { claro: "#f3ede2", escuro: "#0c0d10" };

const temaAtual = () => document.documentElement.dataset.tema;

function aplicar(tema) {
  document.documentElement.dataset.tema = tema;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", COR_DA_BARRA[tema]);
  const botao = document.getElementById("tema");
  if (botao) {
    botao.setAttribute("aria-pressed", String(tema === "escuro"));
    botao.setAttribute("aria-label", tema === "escuro" ? "Mudar para o tema claro" : "Mudar para o tema escuro");
  }
}

function salvar(tema) {
  try {
    localStorage.setItem(CHAVE, tema);
  } catch {
    // Navegacao privada pode bloquear o armazenamento: o tema vale so ate fechar a pagina.
  }
}

export function iniciarTema() {
  aplicar(temaAtual() || "escuro");
  document.getElementById("tema")?.addEventListener("click", () => {
    const novo = temaAtual() === "escuro" ? "claro" : "escuro";
    salvar(novo);
    aplicar(novo);
  });
  matchMedia("(prefers-color-scheme: light)").addEventListener("change", (e) => {
    let escolhido = null;
    try {
      escolhido = localStorage.getItem(CHAVE);
    } catch {
      /* sem armazenamento: segue o sistema */
    }
    if (!escolhido) aplicar(e.matches ? "claro" : "escuro");
  });
}
