// Espelho do funcionario: pares entrada/saida por dia, com marcas de ajuste, justificativa e de horario.

import { api } from "./api.js";
import { agruparPorDia, blocoDeHorario, chipsDeHorario, h, horaLocal, periodoDatas } from "./util.js";

const $ = (id) => document.getElementById(id);

export function desenharEspelho(dados) {
  const lista = $("espelho-lista");
  lista.replaceChildren(...blocoDeHorario(dados));
  if (!dados.pares.length) {
    lista.append(h("p", { class: "vazio" }, "Nenhuma batida neste período."));
    return;
  }
  for (const [dia, pares] of agruparPorDia(dados.pares)) {
    lista.append(
      h(
        "section",
        { class: "dia" },
        h("h2", { class: "dia-titulo" }, dia),
        ...pares.map((p) => {
          const marcas = [];
          if (p.entrada.justificativa_id || p.saida?.justificativa_id) {
            marcas.push(h("span", { class: "chip alerta" }, "justificada"));
          }
          if (p.entrada.manual || p.saida?.manual) marcas.push(h("span", { class: "chip alerta" }, "ajuste do RH"));
          marcas.push(...chipsDeHorario(p));
          if (!p.saida) marcas.push(h("span", { class: "chip erro" }, "sem saída"));
          return h(
            "div",
            { class: "par" },
            h("span", { class: "hora" }, horaLocal(p.entrada.ts_local)),
            h("span", { class: "seta", "aria-hidden": "true" }, "→"),
            h("span", { class: "hora" }, p.saida ? horaLocal(p.saida.ts_local) : "—"),
            ...marcas,
          );
        }),
      ),
    );
  }
}

export async function carregarEspelho(nomePeriodo) {
  const { data_ini, data_fim } = periodoDatas(nomePeriodo);
  $("espelho-status").textContent = "Carregando…";
  const dados = await api(`/marcacoes/me?data_ini=${data_ini}&data_fim=${data_fim}`);
  desenharEspelho(dados);
  $("espelho-status").textContent = "";
}
