import assert from "node:assert/strict";
import test from "node:test";
import {criarGrafoVivo} from "../grafo-vivo.mjs";

function cena(t) {
  const quadros = new Map();
  const arcos = [];
  let frame = 0;
  const canvas = new EventTarget();
  const desenho = {
    setTransform() {}, clearRect() { arcos.length = 0; }, beginPath() {}, moveTo() {}, lineTo() {},
    fill() {}, stroke() {}, strokeText() {}, fillText() {}, measureText() { return {width: 30}; },
    arc(x, y, raio) { arcos.push({x, y, raio}); },
  };
  Object.assign(canvas, {clientWidth: 400, clientHeight: 400, width: 400, height: 400,
    getContext: () => desenho, setPointerCapture() {}, style: {},
    getBoundingClientRect: () => ({left: 0, top: 0})});
  const globais = {
    document: new EventTarget(),
    window: {devicePixelRatio: 1, matchMedia: () => ({matches: false})},
    requestAnimationFrame: callback => {quadros.set(++frame, callback); return frame;},
    cancelAnimationFrame: id => quadros.delete(id),
    ResizeObserver: class {observe() {} disconnect() {}},
  };
  for (const [nome, valor] of Object.entries(globais)) {
    const anterior = Object.getOwnPropertyDescriptor(globalThis, nome);
    Object.defineProperty(globalThis, nome, {value: valor, configurable: true});
    t.after(() => {
      if (anterior) Object.defineProperty(globalThis, nome, anterior);
      else delete globalThis[nome];
    });
  }
  const chamados = [];
  const vivo = criarGrafoVivo(canvas, {aoAbrir: no => chamados.push(no.id)});
  return {
    vivo, chamados, arcos,
    emitir(tipo, id, x, y, pointerType = "mouse") {
      canvas.dispatchEvent(Object.assign(new Event(tipo), {
        pointerId: id, pointerType, offsetX: x, offsetY: y, clientX: x, clientY: y, button: 0,
      }));
    },
    quadro() {
      const callbacks = [...quadros.values()];
      quadros.clear();
      for (const callback of callbacks) callback();
    },
  };
}

const chamado = {id: "inc:1", abrir: "incidente", x: 0, y: 0, grau: 1, rotulo: "INC1", cor: "#a8f769"};
const ancora = {id: "grupo:N2", ancora: true, fixo: true, x: 30, y: 0, grau: 1, rotulo: "N2", cor: "#a8f769"};
const arestas = [{origem: chamado.id, destino: ancora.id, peso: 1}];

test("cancelar o ponteiro não abre um chamado", t => {
  const s = cena(t);
  s.vivo.definir({nos: [chamado]});
  s.emitir("pointerdown", 1, 200, 200);
  s.emitir("pointercancel", 1, 200, 200);
  assert.deepEqual(s.chamados, []);
  s.emitir("pointerdown", 1, 200, 200);
  s.emitir("pointerup", 1, 200, 200);
  assert.deepEqual(s.chamados, ["inc:1"]);
});

test("iniciar uma pinça durante o arraste solta o chamado para voltar à simulação", t => {
  const s = cena(t);
  s.vivo.definir({nos: [chamado, ancora], arestas});
  s.emitir("pointerdown", 1, 200, 200, "touch");
  s.emitir("pointerdown", 2, 300, 220, "touch");
  s.emitir("pointermove", 2, 345, 220, "touch");
  s.emitir("pointerup", 2, 345, 220, "touch");
  s.emitir("pointerup", 1, 200, 200, "touch");
  s.quadro();
  const x = s.arcos[0].x;
  for (let i = 0; i < 7; i++) s.quadro();
  assert(Math.abs(s.arcos[0].x - x) > 2, "um chamado solto se reorganiza ao lado da âncora");
  assert.deepEqual(s.chamados, []);
});

test("uma âncora arrastada permanece no lugar após mudar a estrutura", t => {
  const s = cena(t);
  s.vivo.definir({nos: [ancora]});
  s.emitir("pointerdown", 1, 230, 200);
  s.emitir("pointermove", 1, 275, 225);
  s.emitir("pointerup", 1, 275, 225);
  s.vivo.definir({nos: [ancora, chamado], arestas});
  for (let i = 0; i < 7; i++) s.quadro();
  assert.deepEqual([s.arcos[0].x, s.arcos[0].y], [275, 225]);
});
