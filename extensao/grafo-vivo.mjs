import {FORCAS_PADRAO, criarEstado, passo} from "./simulacao.mjs";
import {COR_NEUTRA} from "./projecao.mjs";

const COR_ARESTA = "rgba(156, 205, 159, 0.38)";
const COR_ANCORA = "#a8f769";
const COR_HALO = "#19291d";
const LARGURAS = [0.85, 1.28, 1.75, 2.25, 2.75, 3.2];

function raioDe(no) {
  return Math.min(16, 4.4 + Math.sqrt(no.grau || 0) * 1.8);
}

function deslocamento(id) {
  let hash = 0;
  for (const caractere of id) hash = (hash * 33 + caractere.charCodeAt(0)) >>> 0;
  const angulo = (hash % 360) * Math.PI / 180;
  return {x: Math.cos(angulo) * 28, y: Math.sin(angulo) * 28};
}

export function criarGrafoVivo(canvas, {aoAbrir, aoSelecionar} = {}) {
  const contexto = canvas.getContext("2d");
  const abortar = new AbortController();
  const sinal = abortar.signal;
  let estado = null;
  let lotesArestas = [];
  let vizinhos = new Map();
  let forcas = {...FORCAS_PADRAO};
  let camera = {x: 0, y: 0, k: 1};
  let hover = null;
  let destaqueId = null;
  let quadro = 0;
  let vivo = true;
  const ponteiros = new Map();
  let arraste = null;
  let pinca = null;
  let ultimoClique = {id: "", quando: 0};
  const reduzido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function dimensoes() {
    return {w: canvas.clientWidth || 1, h: canvas.clientHeight || 1};
  }
  function ajustarBitmap({w, h}) {
    const dpr = window.devicePixelRatio || 1;
    const largura = Math.max(1, Math.round(w * dpr));
    const altura = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== largura || canvas.height !== altura) {
      canvas.width = largura;
      canvas.height = altura;
    }
  }
  function paraTela(x, y, {w, h}) {
    return {x: w / 2 + (x - camera.x) * camera.k, y: h / 2 + (y - camera.y) * camera.k};
  }
  function paraMundo(x, y) {
    const {w, h} = dimensoes();
    return {x: camera.x + (x - w / 2) / camera.k, y: camera.y + (y - h / 2) / camera.k};
  }
  function nosVisiveis() {
    return estado?.nos || [];
  }
  function noEm(x, y) {
    let escolhido = null;
    let melhor = Infinity;
    const tamanho = dimensoes();
    for (const no of nosVisiveis()) {
      const tela = paraTela(no.x, no.y, tamanho);
      const distancia = (tela.x - x) ** 2 + (tela.y - y) ** 2;
      const alcance = raioDe(no) + 6;
      if (distancia <= alcance * alcance && distancia < melhor) { melhor = distancia; escolhido = no; }
    }
    return escolhido;
  }
  function pedirQuadro() {
    if (!vivo || quadro || document.hidden) return;
    quadro = requestAnimationFrame(tick);
  }
  function aquecer(valor) {
    if (!estado) return;
    estado.alpha = Math.max(estado.alpha, valor);
    estado.parado = false;
    pedirQuadro();
  }
  function indexarArestas() {
    lotesArestas = LARGURAS.map(() => []);
    vizinhos = new Map(estado.nos.map(no => [no.id, new Set([no.id])]));
    for (const mola of estado.molas) {
      const faixa = Math.min(LARGURAS.length - 1, Math.floor(Math.log2(mola.peso + 1) * 0.8));
      lotesArestas[faixa].push(mola);
      vizinhos.get(mola.a.id).add(mola.b.id);
      vizinhos.get(mola.b.id).add(mola.a.id);
    }
  }
  function desenharArestas(pontos, {w, h}, foco) {
    contexto.lineCap = "round";
    contexto.strokeStyle = COR_ARESTA;
    const opacidades = foco ? [0.09, 0.8] : [0.55];
    for (const [camada, opacidade] of opacidades.entries()) {
      contexto.globalAlpha = opacidade;
      for (const [faixa, lote] of lotesArestas.entries()) {
        if (!lote.length) continue;
        contexto.lineWidth = LARGURAS[faixa];
        contexto.beginPath();
        for (const {a, b} of lote) {
          const ligada = a.id === foco || b.id === foco;
          if (foco && ligada !== (camada === 1)) continue;
          const ta = pontos[a.ordem], tb = pontos[b.ordem];
          if (ta.x < 0 && tb.x < 0 || ta.x > w && tb.x > w || ta.y < 0 && tb.y < 0 || ta.y > h && tb.y > h) continue;
          contexto.moveTo(ta.x, ta.y);
          contexto.lineTo(tb.x, tb.y);
        }
        contexto.stroke();
      }
    }
  }
  function reservarRotulo(grade, caixa, forcar) {
    const ocupadas = [];
    const x0 = Math.floor(caixa.x / 32), x1 = Math.floor((caixa.x + caixa.w) / 32);
    const y0 = Math.floor(caixa.y / 12), y1 = Math.floor((caixa.y + caixa.h) / 12);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const chave = x + ":" + y;
        if (!forcar && grade.has(chave)) return false;
        ocupadas.push(chave);
      }
    }
    for (const chave of ocupadas) grade.add(chave);
    return true;
  }
  function desenhar() {
    if (!vivo) return;
    const tamanho = dimensoes();
    const {w, h} = tamanho;
    ajustarBitmap(tamanho);
    const dpr = canvas.width / w;
    contexto.setTransform(dpr, 0, 0, dpr, 0, 0);
    contexto.clearRect(0, 0, w, h);
    if (!estado) return;
    const nos = nosVisiveis();
    const foco = hover || destaqueId;
    const relacionados = vizinhos.get(foco);
    const pontos = nos.map(no => paraTela(no.x, no.y, tamanho));
    desenharArestas(pontos, tamanho, relacionados && foco);
    const grauMinimo = nos.length <= 14 || camera.k >= 1.3 ? 0
      : camera.k >= 0.95 ? 2 : camera.k >= 0.6 ? 5 : Infinity;
    const gradeRotulos = new Set();
    contexto.font = "650 12px Inter, system-ui, sans-serif";
    for (const no of nos) {
      const tela = pontos[no.ordem];
      if (tela.x < -20 || tela.x > w + 20 || tela.y < -20 || tela.y > h + 20) continue;
      const raio = raioDe(no);
      const ativo = !relacionados || relacionados.has(no.id);
      contexto.globalAlpha = ativo ? 1 : 0.14;
      contexto.beginPath();
      contexto.fillStyle = no.cor || COR_NEUTRA;
      contexto.arc(tela.x, tela.y, raio, 0, Math.PI * 2);
      contexto.fill();
      if (no.ancora) {
        contexto.strokeStyle = COR_ANCORA;
        contexto.lineWidth = 1.6;
        contexto.beginPath();
        contexto.arc(tela.x, tela.y, raio + 3.5, 0, Math.PI * 2);
        contexto.stroke();
      }
      const forcar = no.id === foco || no.ancora && camera.k >= 0.45;
      if ((!forcar && !relacionados?.has(no.id) && no.grau < grauMinimo) || !no.rotulo) continue;
      const texto = no.rotulo.length > 22 ? no.rotulo.slice(0, 21) + "…" : no.rotulo;
      const larguraTexto = contexto.measureText(texto).width;
      const paraEsquerda = tela.x + raio + 8 + larguraTexto > w - 8;
      const textoX = paraEsquerda ? tela.x - raio - 4 - larguraTexto : tela.x + raio + 4;
      const caixa = {x: textoX, y: tela.y - 8, w: larguraTexto, h: 14};
      if (!reservarRotulo(gradeRotulos, caixa, forcar)) continue;
      contexto.globalAlpha = ativo ? 1 : 0.2;
      contexto.lineWidth = 4;
      contexto.lineJoin = "round";
      contexto.strokeStyle = COR_HALO;
      contexto.strokeText(texto, textoX, tela.y + 4);
      contexto.fillStyle = "#f4f8f2";
      contexto.fillText(texto, textoX, tela.y + 4);
    }
    contexto.globalAlpha = 1;
  }
  function tick() {
    quadro = 0;
    if (!vivo || document.hidden) return;
    if (estado && !estado.parado) {
      if (!reduzido) passo(estado, forcas);
      else {
        const prazo = performance.now() + 7;
        let passos = 0;
        do {
          passo(estado, forcas);
          passos++;
        } while (!estado.parado && passos < 16 && performance.now() < prazo);
        if (!estado.parado && !ponteiros.size) {
          pedirQuadro();
          return;
        }
      }
    }
    desenhar();
    if (estado && !estado.parado) pedirQuadro();
  }
  function definir(grafo, {nascerNaAncora = false} = {}) {
    const anterior = new Map((estado?.nos || []).map(no => [no.id, no]));
    const nos = (grafo.nos || []).map(no => {
      const velho = anterior.get(no.id);
      if (!velho) return {...no};
      if (no.ancora) {
        return velho.ancora && velho.ancoraReposicionada
          ? {...no, x: velho.x, y: velho.y, ancoraReposicionada: true}
          : {...no};
      }
      return {...no, x: velho.x, y: velho.y, vx: velho.vx, vy: velho.vy};
    });
    if (nascerNaAncora) {
      const ancoras = new Map(nos.filter(no => no.ancora).map(no => [no.id, no]));
      for (const no of nos) {
        const ancora = !anterior.has(no.id) && ancoras.get(no.ancoraId);
        if (!ancora) continue;
        const salto = deslocamento(no.id);
        no.x = ancora.x + salto.x;
        no.y = ancora.y + salto.y;
      }
    }
    if (arraste?.no) {
      const emArraste = nos.find(no => no.id === arraste.no.id);
      if (emArraste) {
        emArraste.x = arraste.no.x;
        emArraste.y = arraste.no.y;
        emArraste.fixo = true;
        arraste.no = emArraste;
      } else {
        encerrarArraste(true);
      }
    }
    const temperatura = estado?.alpha || 0;
    estado = criarEstado(nos, grafo.arestas || []);
    if (anterior.size) estado.alpha = Math.max(0.45, temperatura);
    if (hover && !estado.porId.has(hover)) hover = null;
    indexarArestas();
    pedirQuadro();
  }
  function enquadrar() {
    const nos = nosVisiveis();
    if (!nos.length) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const no of nos) {
      minX = Math.min(minX, no.x); minY = Math.min(minY, no.y);
      maxX = Math.max(maxX, no.x); maxY = Math.max(maxY, no.y);
    }
    const {w, h} = dimensoes();
    const largura = Math.max(48, maxX - minX + 80);
    const altura = Math.max(48, maxY - minY + 48);
    camera.k = Math.min(2.2, Math.max(0.2, Math.min((w - 28) / largura, (h - 28) / altura)));
    camera.x = (minX + maxX) / 2;
    camera.y = (minY + maxY) / 2;
    pedirQuadro();
  }
  function destacar(id) {
    destaqueId = id || null;
    pedirQuadro();
  }
  function recolorir(nos) {
    if (!estado) return;
    const cores = new Map(nos.map(no => [no.id, no.cor]));
    for (const no of estado.nos) if (cores.has(no.id)) no.cor = cores.get(no.id);
    pedirQuadro();
  }
  function ajustarForcas(novas) {
    forcas = {...forcas, ...novas};
    aquecer(0.7);
  }
  function destruir() {
    vivo = false;
    if (quadro) cancelAnimationFrame(quadro);
    abortar.abort();
    observador.disconnect();
  }

  canvas.addEventListener("wheel", evento => {
    evento.preventDefault();
    const antes = paraMundo(evento.offsetX, evento.offsetY);
    camera.k = Math.min(4, Math.max(0.18, camera.k * Math.exp(-evento.deltaY * 0.0011)));
    const depois = paraMundo(evento.offsetX, evento.offsetY);
    camera.x += antes.x - depois.x;
    camera.y += antes.y - depois.y;
    pedirQuadro();
  }, {passive: false, signal: sinal});

  function pontoDoPonteiro(evento) {
    const {left, top} = canvas.getBoundingClientRect();
    return {x: evento.clientX - left, y: evento.clientY - top};
  }
  function iniciarArraste(id, ponto, no, moveu = false) {
    const mundo = no && paraMundo(ponto.x, ponto.y);
    arraste = {id, no, inicio: ponto, ultimo: ponto, moveu,
      deslocX: no ? no.x - mundo.x : 0, deslocY: no ? no.y - mundo.y : 0};
    if (no) {
      no.fixo = true;
      no.vx = 0;
      no.vy = 0;
    }
    canvas.style.cursor = "grabbing";
  }
  function encerrarArraste(cancelado) {
    if (!arraste) return;
    const {no, moveu} = arraste;
    arraste = null;
    if (!no) return;
    no.fixo = Boolean(no.ancora);
    if (no.ancora && moveu) no.ancoraReposicionada = true;
    if (cancelado || moveu) {
      ultimoClique = {id: "", quando: 0};
      aquecer(0.25);
      return;
    }
    const agora = performance.now();
    const duplo = ultimoClique.id === no.id && agora - ultimoClique.quando < 450;
    ultimoClique = {id: duplo ? "" : no.id, quando: agora};
    aoSelecionar?.(no);
    if (no.abrir === "incidente" || duplo) aoAbrir?.(no);
  }
  function medirPinca() {
    const [a, b] = ponteiros.values();
    return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distancia: Math.hypot(a.x - b.x, a.y - b.y) || 1};
  }
  function iniciarPinca() {
    const centro = medirPinca();
    pinca = {distancia: centro.distancia, escala: camera.k, mundo: paraMundo(centro.x, centro.y)};
  }

  canvas.addEventListener("pointerdown", evento => {
    if (evento.pointerType === "mouse" && evento.button !== 0) return;
    const ponto = pontoDoPonteiro(evento);
    canvas.setPointerCapture(evento.pointerId);
    ponteiros.set(evento.pointerId, ponto);
    if (ponteiros.size === 1) {
      iniciarArraste(evento.pointerId, ponto, noEm(ponto.x, ponto.y));
    } else if (ponteiros.size === 2) {
      encerrarArraste(true);
      iniciarPinca();
    }
  }, {signal: sinal});
  canvas.addEventListener("pointermove", evento => {
    const ponto = pontoDoPonteiro(evento);
    if (!ponteiros.has(evento.pointerId)) {
      if (evento.pointerType === "touch" || ponteiros.size) return;
      const sob = noEm(ponto.x, ponto.y);
      const id = sob?.id || null;
      if (id !== hover) { hover = id; pedirQuadro(); }
      canvas.style.cursor = sob ? "pointer" : "grab";
      return;
    }
    ponteiros.set(evento.pointerId, ponto);
    if (pinca) {
      const centro = medirPinca();
      camera.k = Math.min(4, Math.max(0.18, pinca.escala * centro.distancia / pinca.distancia));
      const depois = paraMundo(centro.x, centro.y);
      camera.x += pinca.mundo.x - depois.x;
      camera.y += pinca.mundo.y - depois.y;
      pedirQuadro();
      return;
    }
    if (!arraste || arraste.id !== evento.pointerId) return;
    if (Math.hypot(ponto.x - arraste.inicio.x, ponto.y - arraste.inicio.y) > 4) arraste.moveu = true;
    if (!arraste.moveu) return;
    if (arraste.no) {
      const mundo = paraMundo(ponto.x, ponto.y);
      arraste.no.x = mundo.x + arraste.deslocX;
      arraste.no.y = mundo.y + arraste.deslocY;
      aquecer(0.32);
    } else {
      camera.x -= (ponto.x - arraste.ultimo.x) / camera.k;
      camera.y -= (ponto.y - arraste.ultimo.y) / camera.k;
      pedirQuadro();
    }
    arraste.ultimo = ponto;
  }, {signal: sinal});
  function soltar(evento) {
    if (!ponteiros.delete(evento.pointerId)) return;
    if (pinca) {
      if (ponteiros.size >= 2) iniciarPinca();
      else {
        pinca = null;
        if (ponteiros.size === 1) {
          const [[id, ponto]] = ponteiros;
          iniciarArraste(id, ponto, null, true);
        }
      }
    } else if (arraste?.id === evento.pointerId) {
      encerrarArraste(evento.type !== "pointerup");
    }
    if (!ponteiros.size) canvas.style.cursor = "grab";
  }
  canvas.addEventListener("pointerup", soltar, {signal: sinal});
  canvas.addEventListener("pointercancel", soltar, {signal: sinal});
  canvas.addEventListener("lostpointercapture", soltar, {signal: sinal});
  canvas.addEventListener("pointerleave", () => {
    if (ponteiros.size) return;
    if (hover) { hover = null; pedirQuadro(); }
    canvas.style.cursor = "grab";
  }, {signal: sinal});

  const observador = new ResizeObserver(() => pedirQuadro());
  observador.observe(canvas);
  canvas.style.cursor = "grab";
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pedirQuadro(); }, {signal: sinal});

  return {definir, destacar, recolorir, ajustarForcas, enquadrar, destruir};
}
