export const TIPOS_LINO = {
  sistema: "Sistema", modulo: "Módulo", servico: "Serviço", local: "Local",
  pessoa: "Pessoa", equipe: "Equipe", data: "Data", dia: "Dia",
  identificador: "Identificador", termo: "Termo",
};

const normalizar = texto => String(texto ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function agrupar(vinculos, busca = "", tipo = "") {
  const tags = new Map();
  const termo = normalizar(busca);
  for (const {tag, incidente, ...vinculo} of vinculos) {
    if (tipo && tag.tipo !== tipo || !normalizar(tag.valor).includes(termo)) continue;
    if (!tags.has(tag.id)) tags.set(tag.id, {...tag, incidentes: new Map()});
    tags.get(tag.id).incidentes.set(incidente.id, {...incidente, idVinculo: vinculo.id, fontes: vinculo.fontes});
  }
  return [...tags.values()].sort((a, b) => b.incidentes.size - a.incidentes.size || a.valor.localeCompare(b.valor, "pt-BR"));
}

export function projetar(vinculos, {busca = "", tipo = ""} = {}) {
  const tags = agrupar(vinculos, busca, tipo);
  const nos = new Map();
  const arestas = [];
  for (const tag of tags) {
    const origem = "tag:" + tag.id;
    nos.set(origem, {id: origem, camada: "tag", rotulo: tag.valor, tipo: tag.tipo, grau: tag.incidentes.size});
    for (const incidente of tag.incidentes.values()) {
      const destino = "inc:" + incidente.id;
      if (!nos.has(destino)) nos.set(destino, {id: destino, camada: "incidente", rotulo: incidente.numero, grau: 0});
      nos.get(destino).grau++;
      arestas.push({origem, destino, peso: 1});
    }
  }
  return {tags, nos: [...nos.values()], arestas};
}
