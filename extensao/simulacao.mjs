export const FORCAS_PADRAO = Object.freeze({
  repulsao: 280,
  distancia: 72,
  forcaAresta: 0.08,
  centro: 0.018,
});

const RESFRIAMENTO = 0.98;
const ALPHA_MINIMO = 0.012;
const VIZINHOS_BRUTOS = 160;
const CELULA_DIRETA = 12;

export function criarEstado(nos, arestas = []) {
  nos.forEach((no, i) => {
    if (!Number.isFinite(no.x) || !Number.isFinite(no.y)) {
      const angulo = i * 2.399963229728653;
      const raio = 36 + (i % 6) * 14;
      no.x = Math.cos(angulo) * raio;
      no.y = Math.sin(angulo) * raio;
    }
    no.vx = Number.isFinite(no.vx) ? no.vx : 0;
    no.vy = Number.isFinite(no.vy) ? no.vy : 0;
    no.fixo = Boolean(no.fixo);
    no.ordem = i;
  });
  const porId = new Map(nos.map(no => [no.id, no]));
  const molas = [];
  for (const aresta of arestas) {
    const a = porId.get(aresta.origem), b = porId.get(aresta.destino);
    if (a && b) molas.push({a, b, peso: aresta.peso || 1});
  }
  return {nos, arestas, molas, porId, alpha: 1, parado: false};
}

function empurrar(a, b, forcas, alpha) {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  let dist2 = dx * dx + dy * dy;
  if (dist2 < 1e-4) {
    const angulo = ((a.id || "").length + 1) * 2.399963229728653;
    dx = Math.cos(angulo);
    dy = Math.sin(angulo);
    dist2 = 1;
  }
  const dist = Math.sqrt(dist2);
  const intensidade = (forcas.repulsao * alpha) / dist2;
  const fx = (dx / dist) * intensidade;
  const fy = (dy / dist) * intensidade;
  if (!a.fixo) { a.vx -= fx; a.vy -= fy; }
  if (!b.fixo) { b.vx += fx; b.vy += fy; }
}

function repelirCelula(no, x, y, massa, forca) {
  let dx = no.x - x, dy = no.y - y;
  let dist2 = dx * dx + dy * dy;
  if (dist2 < 1e-4) {
    const angulo = (no.ordem + 1) * 2.399963229728653;
    dx = Math.cos(angulo);
    dy = Math.sin(angulo);
    dist2 = 1;
  }
  const intensidade = forca * massa / (dist2 * Math.sqrt(dist2));
  no.vx += dx * intensidade;
  no.vy += dy * intensidade;
}

function repelir(nos, forcas, alpha) {
  if (nos.length <= VIZINHOS_BRUTOS) {
    for (let i = 0; i < nos.length; i++) {
      for (let j = i + 1; j < nos.length; j++) empurrar(nos[i], nos[j], forcas, alpha);
    }
    return;
  }
  const lado = Math.max(18, Math.min(48, forcas.distancia / 2));
  const grades = new Map();
  for (const no of nos) {
    const cx = Math.floor(no.x / lado), cy = Math.floor(no.y / lado);
    const chave = cx + ":" + cy;
    let celula = grades.get(chave);
    if (!celula) {
      celula = {cx, cy, somaX: 0, somaY: 0, nos: []};
      grades.set(chave, celula);
    }
    celula.nos.push(no);
    celula.somaX += no.x;
    celula.somaY += no.y;
  }
  const forca = forcas.repulsao * alpha;
  for (const celula of grades.values()) {
    const vizinhas = [];
    for (let x = celula.cx - 1; x <= celula.cx + 1; x++) {
      for (let y = celula.cy - 1; y <= celula.cy + 1; y++) {
        const vizinha = grades.get(x + ":" + y);
        if (vizinha) vizinhas.push(vizinha);
      }
    }
    for (const no of celula.nos) {
      if (no.fixo) continue;
      for (const vizinha of vizinhas) {
        if (vizinha.nos.length <= CELULA_DIRETA) {
          for (const outro of vizinha.nos) if (outro !== no) repelirCelula(no, outro.x, outro.y, 1, forca);
        } else {
          // A célula densa age pelo seu centro de massa, descontando o próprio nó.
          const mesma = celula === vizinha;
          const massa = vizinha.nos.length - Number(mesma);
          const x = (vizinha.somaX - (mesma ? no.x : 0)) / massa;
          const y = (vizinha.somaY - (mesma ? no.y : 0)) / massa;
          repelirCelula(no, x, y, massa, forca);
        }
      }
    }
  }
}

export function passo(estado, forcas = FORCAS_PADRAO) {
  if (estado.parado || estado.alpha < ALPHA_MINIMO) {
    estado.alpha = 0;
    estado.parado = true;
    return estado;
  }
  const alpha = estado.alpha;
  repelir(estado.nos, forcas, alpha);
  for (const {a, b, peso} of estado.molas) {
    if (a.fixo && b.fixo) continue;
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < 1e-4) { dx = 1; dy = 0; dist = 1; }
    const intensidade = (dist - forcas.distancia) * forcas.forcaAresta * alpha * peso;
    const fx = (dx / dist) * intensidade;
    const fy = (dy / dist) * intensidade;
    if (!a.fixo) { a.vx += fx; a.vy += fy; }
    if (!b.fixo) { b.vx -= fx; b.vy -= fy; }
  }
  for (const no of estado.nos) {
    if (no.fixo) { no.vx = 0; no.vy = 0; continue; }
    no.vx -= no.x * forcas.centro * alpha;
    no.vy -= no.y * forcas.centro * alpha;
    no.vx *= 0.55;
    no.vy *= 0.55;
    const velocidade = Math.hypot(no.vx, no.vy);
    if (velocidade > 28) { no.vx = no.vx / velocidade * 28; no.vy = no.vy / velocidade * 28; }
    no.x += no.vx;
    no.y += no.vy;
  }
  estado.alpha *= RESFRIAMENTO;
  if (estado.alpha < ALPHA_MINIMO) { estado.alpha = 0; estado.parado = true; }
  return estado;
}
