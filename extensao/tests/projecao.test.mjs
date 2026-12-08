import assert from "node:assert/strict";
import test from "node:test";
import {CAMADAS, COR_AMBAR, COR_LINHA, COR_NEUTRA, COR_VERDE, LIMITE_NOS, corCalor, escalaCalor, projetar} from "../projecao.mjs";
import * as projecao from "../projecao.mjs";

const tag = (id, valor, tipo = "sistema") => ({id, valor, tipo});
const vinculo = (incidente, etiqueta, extra = {}) => ({
  id: etiqueta.id + ":" + incidente.id,
  tag: etiqueta,
  incidente: {numero: "INC" + incidente.id, titulo: "Chamado", campos: {}, abertoEm: "", ...incidente, ...extra},
  fontes: ["short_description"],
});

test("cada camada vira nó e os dois tipos de aresta ligam o que prometem", () => {
  const estoque = tag("t1", "Estoque");
  const rede = tag("t2", "Rede", "servico");
  const base = {campos: {grupo: "Service Desk", prioridade: "1 - Crítica", estado: "Novo", categoria: "Rede", ic: "Roteador"}};
  const dados = [
    vinculo({id: "a", ...base}, estoque),
    vinculo({id: "a", ...base}, rede),
    vinculo({id: "b", campos: {grupo: "Campo"}}, estoque),
  ];
  for (const camada of CAMADAS) {
    const proj = projetar(dados, {vertices: [camada.id], arestas: "juntos"});
    assert.ok(proj.nos.length >= 1, camada.id);
    assert.ok(proj.nos.every(no => no.camada === camada.id));
  }
  const pertence = projetar(dados, {vertices: ["tag", "incidente"], arestas: "pertence"});
  assert.equal(pertence.arestas.length, 3);
  assert.ok(pertence.arestas.every(aresta => aresta.origem.startsWith("inc:") || aresta.destino.startsWith("inc:")));
  const juntos = projetar(dados, {vertices: ["tag"], arestas: "juntos"});
  const pares = juntos.arestas.map(aresta => [aresta.origem, aresta.destino].sort().join());
  assert.deepEqual(pares, ["tag:t1,tag:t2"]);
  const semIncidente = projetar(dados, {vertices: ["tag", "grupo"], arestas: "pertence"});
  assert.ok(semIncidente.arestas.every(aresta => !aresta.origem.startsWith("inc:") && !aresta.destino.startsWith("inc:")));
});

test("coocorrência acumula o peso e valores vazios caem na âncora Sem grupo", () => {
  const comum = tag("t1", "Estoque");
  const dados = [
    vinculo({id: "a", campos: {grupo: "Rede"}}, comum),
    vinculo({id: "a", campos: {grupo: "Rede"}}, tag("t2", "Link")),
    vinculo({id: "b", campos: {grupo: "Rede"}}, comum),
    vinculo({id: "b", campos: {grupo: "Rede"}}, tag("t2", "Link")),
    vinculo({id: "c", campos: {}}, comum),
  ];
  const juntos = projetar(dados, {vertices: ["tag"], arestas: "juntos"});
  assert.equal(juntos.arestas[0].peso, 2);
  const ancorado = projetar(dados, {vertices: ["incidente", "grupo"], arestas: "pertence", ancora: "grupo"});
  const sem = ancorado.nos.find(no => no.camada === "grupo" && no.rotulo === "Sem grupo");
  assert.equal(sem.fixo, true);
  assert.equal(sem.aparecerEm, null);
  assert.ok(ancorado.arestas.some(aresta => aresta.origem === sem.id || aresta.destino === sem.id));
  assert.ok(ancorado.nos.filter(no => no.ancora).every(no => Math.abs(Math.hypot(no.x, no.y) - 240) < 0.01));
});

test("todas as camadas selecionadas aparecem nos dois mapeamentos de arestas", () => {
  const dados = [vinculo({id: "a", campos: {grupo: "N2", prioridade: "1 - Crítica",
    estado: "Novo", categoria: "Rede", ic: "Roteador"}}, tag("ponto", "Bate-Ponto"))];
  for (let escolha = 1; escolha < 2 ** CAMADAS.length; escolha++) {
    const vertices = CAMADAS.filter((_, i) => escolha & (1 << i)).map(camada => camada.id);
    const temIncidente = vertices.includes("incidente");
    const valores = vertices.length - Number(temIncidente);
    for (const arestas of ["pertence", "juntos"]) {
      const grafo = projetar(dados, {vertices, arestas});
      assert.deepEqual(grafo.nos.map(no => no.camada).sort(), [...vertices].sort());
      const pertence = temIncidente && arestas === "pertence";
      assert.equal(grafo.arestas.length, pertence ? valores : Math.max(0, valores * (valores - 1) / 2));
      assert.ok(grafo.arestas.every(({origem, destino}) => [origem, destino].includes("inc:a") === pertence));
    }
  }
});

test("um grupo chamado Sem grupo continua distinto de um valor ausente", () => {
  const dados = [
    vinculo({id: "a", campos: {grupo: "Sem grupo"}}, tag("ponto", "Bate-Ponto")),
    vinculo({id: "b"}, tag("ponto", "Bate-Ponto")),
  ];
  const grafo = projetar(dados, {vertices: ["incidente", "grupo"], ancora: "grupo", cor: "grupo"});
  const grupos = grafo.nos.filter(no => no.camada === "grupo");
  assert.equal(grupos.length, 2);
  assert.equal(grupos.filter(no => no.ausente).length, 1);
  assert.equal(grafo.arestas.length, 2);
});

test("cor categórica, calor e valores vazios", () => {
  assert.equal(corCalor(0), COR_LINHA);
  assert.equal(corCalor(0.5), COR_VERDE);
  assert.equal(corCalor(1), COR_AMBAR);
  const escala = escalaCalor([1, null, 5, undefined]);
  assert.equal(escala.min, 1);
  assert.equal(escala.max, 5);
  assert.equal(escala.cor(null), COR_NEUTRA);
  assert.equal(escalaCalor([3, 3]).cor(3), COR_VERDE);

  const dados = [
    vinculo({id: "a", abertoEm: "2026-11-01 00:00:00", campos: {prioridade: "1 - Crítica", grupo: "Rede"}}, tag("t1", "Estoque")),
    vinculo({id: "b", abertoEm: "2026-11-03 00:00:00", campos: {prioridade: "3 - Moderada", grupo: "Rede"}}, tag("t2", "Link", "servico")),
    vinculo({id: "c", abertoEm: "", campos: {prioridade: "", grupo: "Campo"}}, tag("t3", "Queda", "local")),
  ];
  const tipos = projetar(dados, {cor: "tipo"});
  const estoque = tipos.nos.find(no => no.id === "tag:t1");
  const incidente = tipos.nos.find(no => no.camada === "incidente");
  assert.equal(estoque.cor, tipos.legenda.itens.find(item => item.rotulo === "Sistema").cor);
  assert.equal(incidente.cor, COR_NEUTRA);
  assert.equal(tipos.legenda.tipo, "categorica");

  const agora = Date.parse("2026-11-04T00:00:00Z");
  const calor = projetar(dados, {vertices: ["incidente"], cor: "calor:prioridade", agora});
  const porNumero = Object.fromEntries(calor.nos.map(no => [no.rotulo, no.cor]));
  assert.equal(porNumero.INCa, COR_AMBAR);
  assert.equal(porNumero.INCc, COR_NEUTRA);
  assert.equal(calor.legenda.min, 1);
  assert.equal(calor.legenda.max, 3);
  assert.equal(calor.legenda.quenteNoMinimo, true);
  const iguais = projetar(dados.slice(0, 1).concat([vinculo({id: "d", campos: {prioridade: "1 - Crítica"}}, tag("t9", "Outro"))]),
    {vertices: ["incidente"], cor: "calor:prioridade"});
  assert.ok(iguais.nos.every(no => no.cor === COR_VERDE));

  const idade = projetar(dados, {vertices: ["incidente"], cor: "calor:idade", agora});
  const antigo = idade.nos.find(no => no.rotulo === "INCa");
  const semData = idade.nos.find(no => no.rotulo === "INCc");
  const recente = idade.nos.find(no => no.rotulo === "INCb");
  assert.equal(antigo.cor, COR_AMBAR);
  assert.equal(recente.cor, COR_LINHA);
  assert.equal(semData.cor, COR_NEUTRA);
  assert.equal(idade.legenda.min, agora - Date.parse("2026-11-03T00:00:00Z"));
});

test("a ordem temporal coloca chamados sem data na frente", () => {
  const dados = [
    vinculo({id: "3", abertoEm: "2026-11-03 00:00:00"}, tag("t3", "C")),
    vinculo({id: "1", abertoEm: ""}, tag("t1", "A")),
    vinculo({id: "2", abertoEm: "2026-11-01 00:00:00"}, tag("t2", "B")),
  ];
  const proj = projetar(dados, {vertices: ["incidente", "tag"]});
  const ordem = proj.nos.filter(no => no.camada === "incidente").sort((a, b) => a.aparecerEm - b.aparecerEm);
  assert.equal(ordem[0].semData, true);
  assert.equal(ordem[0].rotulo, "INC1");
  assert.ok(ordem[1].aparecerEm < ordem[2].aparecerEm);
  const tagA = proj.nos.find(no => no.id === "tag:t1");
  assert.equal(tagA.aparecerEm, projecao.SEM_DATA);
});

test("recuar na linha do tempo retira nós, arestas e chamados dos detalhes", () => {
  const ponto = tag("t1", "Bate-Ponto");
  const dados = [
    vinculo({id: "a", campos: {grupo: "N2"}, abertoEm: "2025-02-01 12:00:00"}, ponto),
    vinculo({id: "b", campos: {grupo: "N2"}, abertoEm: "2026-02-01 12:00:00"}, ponto),
    vinculo({id: "c", campos: {grupo: "N2"}}, ponto),
  ];
  const base = projetar(dados, {vertices: ["incidente", "tag", "grupo"], ancora: "grupo"});
  const marcos = projecao.marcosTempo(base);
  assert.deepEqual(marcos, [projecao.SEM_DATA, Date.UTC(2025, 1, 1, 12), Date.UTC(2026, 1, 1, 12)]);
  const meio = projecao.recortarTempo(base, marcos[1]);
  assert.deepEqual(meio.nos.filter(no => no.camada === "incidente").map(no => no.id), ["inc:a", "inc:c"]);
  assert.equal(meio.arestas.length, 4);
  assert.deepEqual(projecao.registrosDoNo(meio, "tag:t1").map(inc => inc.id), ["a", "c"]);
  const inicio = projecao.recortarTempo(base, marcos[0]);
  assert.equal(inicio.arestas.length, 2);
  assert.deepEqual(projecao.registrosDoNo(inicio, "tag:t1").map(inc => inc.id), ["c"]);
  assert.equal(inicio.nos.find(no => no.id === "inc:c").ancoraId, inicio.nos.find(no => no.ancora).id);
});

test("calor lê o código de prioridade mesmo quando o rótulo é traduzido sem numeração", () => {
  const comum = tag("ponto", "Bate-Ponto");
  const dados = [
    vinculo({id: "a", campos: {prioridade: "Crítica"}, prioridadeCodigo: "1"}, comum),
    vinculo({id: "b", campos: {prioridade: "Baixa"}, prioridadeCodigo: "4"}, comum),
    vinculo({id: "c"}, comum),
  ];
  const proj = projetar(dados, {vertices: ["incidente"], cor: "calor:prioridade"});
  assert.deepEqual(proj.nos.map(no => no.cor), [COR_AMBAR, COR_LINHA, COR_NEUTRA]);
  assert.deepEqual([proj.legenda.min, proj.legenda.max, proj.legenda.semValor], [1, 4, true]);
  const semDados = projetar(dados.slice(-1), {vertices: ["incidente"], cor: "calor:prioridade"});
  assert.deepEqual([semDados.legenda.min, semDados.legenda.max, semDados.legenda.semValor], [null, null, true]);
});

test("calor de volume conta a intensidade dos vínculos que aparecem juntos", () => {
  const ponto = tag("ponto", "Bate-Ponto");
  const rede = tag("rede", "Rede");
  const folha = tag("folha", "Folha");
  const dados = [
    vinculo({id: "a"}, ponto), vinculo({id: "a"}, rede),
    vinculo({id: "b"}, ponto), vinculo({id: "b"}, rede),
    vinculo({id: "c"}, folha), vinculo({id: "c"}, rede),
  ];
  const proj = projetar(dados, {vertices: ["tag"], arestas: "juntos", cor: "calor:volume"});
  assert.deepEqual([proj.legenda.min, proj.legenda.max], [1, 3]);
  assert.equal(proj.nos.find(no => no.rotulo === "Rede").cor, COR_AMBAR);
});

test("o teto de nós avisa e preserva as âncoras", () => {
  const dados = [];
  for (let i = 0; i < LIMITE_NOS; i++) dados.push(vinculo({id: String(i), campos: {grupo: "Núcleo"}}, tag("t" + i, "Tag " + i)));
  const proj = projetar(dados, {vertices: ["tag", "incidente", "grupo"], arestas: "pertence", ancora: "grupo"});
  assert.equal(proj.nos.length, LIMITE_NOS);
  assert.match(proj.aviso, new RegExp(LIMITE_NOS + " de " + (LIMITE_NOS * 2 + 1)));
  assert.ok(proj.nos.some(no => no.id === "grupo:Núcleo" && no.fixo));
});

test("exibe até 1.500 nós e avisa assim que o filtro chega a 1.501", () => {
  const emComum = tag("ponto", "Bate-Ponto");
  const dados = Array.from({length: 1500}, (_, i) => vinculo({id: String(i)}, emComum));
  const noLimite = projetar(dados.slice(0, 1499));
  assert.equal(noLimite.nos.length, 1500);
  assert.equal(noLimite.aviso, "");
  const excedente = projetar(dados);
  assert.equal(excedente.nos.length, 1500);
  assert.match(excedente.aviso, /1500 de 1501 nós/);
});
