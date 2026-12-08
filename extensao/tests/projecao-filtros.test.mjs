import assert from "node:assert/strict";
import test from "node:test";
import {projetar, TIPOS_LINO} from "../projecao.mjs";

function vinculo(id, tag, incidente) {
  return {id, tag, incidente: {id: incidente, numero: "INC" + incidente}, fontes: ["short_description"]};
}

test("busca sem acento e sem distinção de caixa combina com o filtro de tipo", () => {
  const dados = [
    vinculo("a", {id: "t1", valor: "Aplicação", tipo: "sistema"}, "1"),
    vinculo("b", {id: "t1", valor: "Aplicação", tipo: "sistema"}, "2"),
    vinculo("c", {id: "t2", valor: "Aplicação", tipo: "servico"}, "3"),
    vinculo("d", {id: "t3", valor: "Banco", tipo: "sistema"}, "4"),
  ];
  const grafo = projetar(dados, {busca: " APLICACAO ", tipo: "sistema"});
  assert.deepEqual(grafo.tags.map(tag => [tag.id, tag.incidentes.size]), [["t1", 2]]);
  assert.deepEqual(grafo.nos.map(({id, camada, rotulo, grau}) => [id, camada, rotulo, grau]).sort(), [
    ["inc:1", "incidente", "INC1", 1],
    ["inc:2", "incidente", "INC2", 1],
    ["tag:t1", "tag", "Aplicação", 2],
  ]);
  assert.deepEqual(grafo.arestas.map(({origem, destino}) => [origem, destino].sort()).sort(), [
    ["inc:1", "tag:t1"], ["inc:2", "tag:t1"],
  ]);
  assert.equal(projetar(dados, {busca: "aplicação"}).tags.length, 2);
  assert.equal(TIPOS_LINO.servico, "Serviço");
});

test("um vínculo repetido não duplica o incidente nem o grau", () => {
  const tag = {id: "tag", tipo: "termo", valor: "Recorrência"};
  const dados = [vinculo("primeiro", tag, "1"), vinculo("segundo", tag, "1")];
  const grafo = projetar(dados);
  assert.equal(grafo.arestas.length, 1);
  assert.equal(grafo.nos.find(no => no.id === "tag:tag").grau, 1);
  assert.equal(grafo.tags[0].incidentes.get("1").idVinculo, "segundo");
});
