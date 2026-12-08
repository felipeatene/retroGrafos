import assert from "node:assert/strict";
import test from "node:test";
import {FORCAS_PADRAO, criarEstado, passo} from "../simulacao.mjs";

const semMola = {repulsao: 400, distancia: 50, forcaAresta: 0, centro: 0};

test("nós sobrepostos se afastam", () => {
  const estado = criarEstado([{id: "a", x: 0, y: 0}, {id: "b", x: 0, y: 0}], []);
  for (let i = 0; i < 12; i++) passo(estado, semMola);
  const [a, b] = estado.nos;
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 1);
});

test("nó fixo não se move", () => {
  const estado = criarEstado([{id: "a", x: 0, y: 0, fixo: true}, {id: "b", x: 0, y: 0}], []);
  for (let i = 0; i < 12; i++) passo(estado, semMola);
  assert.equal(estado.nos[0].x, 0);
  assert.equal(estado.nos[0].y, 0);
  assert.ok(Math.hypot(estado.nos[1].x, estado.nos[1].y) > 0.5);
});

test("alpha converge e a simulação para", () => {
  const estado = criarEstado([{id: "a", x: 0, y: 0}, {id: "b", x: 12, y: 0}], []);
  let anterior = estado.alpha;
  let passos = 0;
  while (!estado.parado && passos < 500) {
    passo(estado);
    assert.ok(estado.alpha <= anterior);
    anterior = estado.alpha;
    passos++;
  }
  assert.equal(estado.parado, true);
  assert.equal(estado.alpha, 0);
  assert.ok(passos < 500);
});

test("1.500 nós concentrados se espalham sem deslocar as âncoras", () => {
  const quantidade = 1500;
  const ancoras = Array.from({length: 8}, (_, i) => ({id: "grupo" + i, x: i * 50, y: 0, fixo: true}));
  const livres = Array.from({length: quantidade - ancoras.length}, (_, i) => ({id: "no" + i, x: (i % 8) * 50, y: 0}));
  const arestas = livres.map((no, i) => ({origem: no.id, destino: ancoras[i % 8].id, peso: 1}));
  const estado = criarEstado([...ancoras, ...livres], arestas);
  for (let i = 0; i < 30; i++) passo(estado);
  assert(estado.nos.every(no => Number.isFinite(no.x) && Number.isFinite(no.y)));
  assert(ancoras.every((no, i) => no.x === i * 50 && no.y === 0));
  assert(new Set(livres.map(no => Math.round(no.y))).size > 20);
});

test("os quatro parâmetros de física alteram o movimento medido", () => {
  const calcular = forcas => {
    const nos = [{id: "a", x: -30, y: 0}, {id: "b", x: 80, y: 0}];
    const estado = criarEstado(nos, [{origem: "a", destino: "b"}]);
    for (let i = 0; i < 6; i++) passo(estado, {...FORCAS_PADRAO, ...forcas});
    return nos.map(no => no.x);
  };
  const padrao = calcular({});
  for (const ajuste of [{repulsao: 800}, {distancia: 100}, {forcaAresta: 0.25}, {centro: 0.08}]) {
    assert.notDeepEqual(calcular(ajuste), padrao);
  }
});
