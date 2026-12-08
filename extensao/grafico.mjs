import {criarGrafoVivo} from "./grafo-vivo.mjs";
import {CAMADAS, CAMPOS_COR, TIPOS_LINO, SEM_DATA, colorir, instanteAberto,
  marcosTempo, projetar, recortarTempo, registrosDoNo} from "./projecao.mjs";
import {registroURL} from "./lote.mjs";
import {FORCAS_PADRAO} from "./simulacao.mjs";

const el = id => document.getElementById(id);
const armazenamento = "lino:grafo:fisica";
const chave = "lino:grafico:" + location.hash.slice(1);
const dataUtc = new Intl.DateTimeFormat("pt-BR", {dateStyle: "short", timeStyle: "short", timeZone: "UTC"});
const compararRotulos = new Intl.Collator("pt-BR").compare;
const linhasLista = new Map();
let grafico;
let proj;
let visao;
let tempos = [];
let selecao = null;
let ancoraPreferida = "grupo";
let vistaEstatica = null;
let reproducao = 0;
let coube = false;

const vivo = criarGrafoVivo(el("grafo"), {
  aoSelecionar: mostrarNo,
  aoAbrir(no) {
    if (no.abrir === "incidente" && grafico) {
      const registro = registrosDoNo(visao, no.id)[0];
      if (registro) chrome.tabs.create({url: registroURL(grafico.origem, registro.tabela || "incident", registro.id)});
    }
  },
});

function opcao(valor, nome) {
  const item = document.createElement("option");
  item.value = valor;
  item.textContent = nome;
  return item;
}

function vertices() {
  return [...document.querySelectorAll("#vertices input:checked")].map(input => input.value);
}

function fisica() {
  return Object.fromEntries([...document.querySelectorAll("#fisica input")].map(input => [input.name, Number(input.value)]));
}

function aplicarFisica(valores, persistir) {
  for (const input of el("fisica").querySelectorAll("input")) {
    const valor = valores[input.name];
    input.value = Number.isFinite(valor) ? valor : FORCAS_PADRAO[input.name];
  }
  const forcas = fisica();
  vivo.ajustarForcas(forcas);
  if (persistir) {
    try { localStorage.setItem(armazenamento, JSON.stringify(forcas)); }
    catch { /* Os controles ainda funcionam quando o navegador bloqueia preferências locais. */ }
  }
}

function mapa() {
  const camadas = vertices();
  const temporal = el("linha").checked;
  el("vertices-nota").hidden = camadas.length !== 1 || temporal;
  for (const input of el("vertices").querySelectorAll("input")) input.disabled = camadas.length === 1 && input.checked;
  const pertence = document.querySelector('input[value="pertence"]');
  const temIncidente = camadas.includes("incidente");
  pertence.disabled = !temIncidente;
  el("arestas-nota").hidden = temIncidente;
  if (!temIncidente && pertence.checked) document.querySelector('input[value="juntos"]').checked = true;
  const disponiveis = CAMADAS.filter(camada => camada.id !== "incidente" && camadas.includes(camada.id));
  const nenhuma = opcao("", "Nenhuma");
  nenhuma.disabled = temporal;
  el("ancora").replaceChildren(nenhuma, ...disponiveis.map(camada => opcao(camada.id, camada.nome)));
  el("ancora").value = disponiveis.some(camada => camada.id === ancoraPreferida) ? ancoraPreferida : "";
  return {vertices: camadas, arestas: document.querySelector('input[name="arestas"]:checked').value,
    cor: el("cor").value, ancora: el("ancora").value || null, busca: el("busca").value, tipo: el("tipo").value, agora: Date.now()};
}

function formatar(valor) {
  if (!Number.isFinite(valor)) return "";
  const cor = el("cor").value;
  if (cor === "calor:prioridade") return "P" + valor;
  if (cor === "calor:idade") return (valor / 86400000).toLocaleString("pt-BR", {maximumFractionDigits: 1}) + " d";
  return Number.isInteger(valor) ? String(valor) : String(Math.round(valor * 10) / 10);
}

function pintarLegenda(legenda) {
  const caixa = el("legenda");
  caixa.replaceChildren();
  if (legenda?.tipo === "calor" && legenda.min != null) {
    const barra = document.createElement("i");
    barra.className = "regua-calor";
    barra.setAttribute("aria-hidden", "true");
    barra.style.setProperty("--de", legenda.de);
    barra.style.setProperty("--meio", legenda.meio);
    barra.style.setProperty("--ate", legenda.ate);
    const intervalo = legenda.min === legenda.max ? formatar(legenda.min)
      : formatar(legenda.min) + " → " + formatar(legenda.max);
    caixa.append(barra, document.createTextNode(intervalo));
  } else if (legenda?.tipo === "calor") {
    caixa.textContent = "Sem dados para esta escala.";
  }
  for (const item of legenda?.itens || []) {
    const marca = document.createElement("i");
    marca.setAttribute("aria-hidden", "true");
    marca.style.background = item.cor;
    const nome = document.createElement("span");
    nome.textContent = item.rotulo;
    caixa.append(marca, nome);
  }
}

function rotuloTempo(tempo) {
  return tempo === SEM_DATA ? "Sem data de abertura" : dataUtc.format(tempo) + " UTC";
}

function pausar() {
  clearInterval(reproducao);
  reproducao = 0;
  el("play").textContent = "Reproduzir";
  el("play").setAttribute("aria-pressed", "false");
}

function tempoSelecionado() {
  const regua = el("regua");
  const temporal = el("linha").checked;
  const maximo = Math.max(0, tempos.length - 1);
  regua.disabled = !temporal || !tempos.length;
  regua.max = String(maximo);
  const indice = Math.min(regua.valueAsNumber || 0, maximo);
  regua.value = String(indice);
  const data = !temporal ? "" : tempos.length ? rotuloTempo(tempos[indice]) : "Sem datas de abertura";
  el("data-corrente").textContent = data;
  regua.setAttribute("aria-valuetext", data);
  return temporal ? tempos[indice] ?? SEM_DATA : null;
}

function mostrarNo(no) {
  if (!no || !grafico) return;
  selecao = no.id;
  pintarDetalhes();
}

function pintarDetalhes() {
  const no = visao.nos.find(no => no.id === selecao);
  selecao = no?.id || null;
  vivo.destacar(selecao);
  el("detalhe").textContent = no?.rotulo || "Selecione um nó";
  const registros = no ? registrosDoNo(visao, no.id) : [];
  el("incidentes").replaceChildren(...registros.map(registro => {
    const li = document.createElement("li");
    const link = document.createElement("a");
    link.textContent = [registro.numero, registro.titulo].filter(Boolean).join(" · ") || "Abrir chamado";
    link.href = registroURL(grafico.origem, registro.tabela || "incident", registro.id);
    link.target = "_blank";
    link.rel = "noopener";
    li.append(link);
    if (visao.limite != null) {
      const instante = instanteAberto(registro.abertoEm);
      const abertura = document.createElement("small");
      abertura.className = "nota";
      abertura.textContent = instante == null ? "Sem data de abertura" : registro.abertoEmExibicao || rotuloTempo(instante);
      li.append(abertura);
    }
    return li;
  }));
}

function pintarLista() {
  const camadas = vertices();
  const camada = camadas.includes("tag") ? "tag" : (camadas.find(id => id !== "incidente") || camadas[0]);
  el("lista-titulo").textContent = CAMADAS.find(item => item.id === camada)?.nome || "Nós";
  const lista = el("tags");
  const focado = lista.contains(document.activeElement) ? document.activeElement.dataset.no : null;
  const nos = visao.nos.filter(no => no.camada === camada).sort((a, b) => b.grau - a.grau || compararRotulos(a.rotulo, b.rotulo));
  const ativos = new Set(nos.map(no => no.id));
  for (const [id, linha] of linhasLista) {
    if (ativos.has(id)) continue;
    linha.li.remove();
    linhasLista.delete(id);
  }
  let cursor = lista.firstElementChild;
  for (const no of nos) {
    const linha = linhasLista.get(no.id) || criarLinha(no);
    linha.no = no;
    if (linha.rotulo.data !== no.rotulo) linha.rotulo.data = no.rotulo;
    const grau = String(no.grau);
    if (linha.grau.textContent !== grau) linha.grau.textContent = grau;
    if (linha.li === cursor) cursor = cursor.nextElementSibling;
    else lista.insertBefore(linha.li, cursor);
  }
  const novoFoco = linhasLista.get(focado)?.botao;
  if (novoFoco && document.activeElement !== novoFoco) novoFoco.focus({preventScroll: true});
}

function criarLinha(no) {
  const li = document.createElement("li");
  const botao = document.createElement("button");
  const rotulo = document.createTextNode(no.rotulo);
  const grau = document.createElement("small");
  const linha = {li, botao, rotulo, grau, no};
  botao.type = "button";
  botao.dataset.no = no.id;
  botao.append(rotulo, grau);
  botao.addEventListener("click", () => mostrarNo(linha.no));
  botao.addEventListener("focus", () => vivo.destacar(no.id));
  botao.addEventListener("blur", () => vivo.destacar(selecao));
  li.append(botao);
  linhasLista.set(no.id, linha);
  return linha;
}

function atualizarVisao({enquadrar = false} = {}) {
  if (!grafico) return;
  const tempo = tempoSelecionado();
  const grafo = tempo == null ? proj : recortarTempo(proj, tempo);
  visao = {...grafo, ...colorir(grafo.nos, el("cor").value, Date.now())};
  const incidentes = new Set(visao.nos.filter(no => no.camada === "incidente").map(no => no.incidenteId));
  if (!vertices().includes("incidente")) {
    for (const no of visao.nos) for (const registro of registrosDoNo(visao, no.id)) incidentes.add(registro.id);
  }
  const aviso = tempo == null ? proj.aviso : proj.aviso && "Seleção completa limitada a 1.500 nós.";
  el("contagem").textContent = visao.nos.length + " nós · " + incidentes.size + " chamados" + (aviso ? " · " + aviso : "");
  el("estado").textContent = visao.nos.length ? "" : "Nenhum nó corresponde à vista atual.";
  pintarLegenda(visao.legenda);
  vivo.definir(visao, {nascerNaAncora: tempo != null});
  if ((enquadrar || !coube) && visao.nos.length) {
    coube = true;
    requestAnimationFrame(() => vivo.enquadrar());
  }
  pintarDetalhes();
  pintarLista();
}

function renderizar(opcoes) {
  if (!grafico) return;
  proj = projetar(grafico.dados, mapa());
  tempos = marcosTempo(proj);
  atualizarVisao(opcoes);
}

function definirCamadas(camadas) {
  for (const input of el("vertices").querySelectorAll("input")) input.checked = camadas.includes(input.value);
}

function alternarLinha() {
  pausar();
  const ativa = el("linha").checked;
  if (ativa && !vistaEstatica) {
    vistaEstatica = {camadas: vertices(), arestas: document.querySelector('input[name="arestas"]:checked').value,
      ancora: ancoraPreferida};
    ancoraPreferida = el("ancora").value || "grupo";
    definirCamadas([...vistaEstatica.camadas, "incidente", "tag", ancoraPreferida]);
    document.querySelector('input[value="pertence"]').checked = true;
    el("regua").value = "0";
  } else if (!ativa && vistaEstatica) {
    definirCamadas(vistaEstatica.camadas);
    ancoraPreferida = vistaEstatica.ancora;
    document.querySelector('input[name="arestas"][value="' + vistaEstatica.arestas + '"]').checked = true;
    vistaEstatica = null;
  }
  el("vertices").disabled = ativa;
  el("arestas").disabled = ativa;
  renderizar();
}

function expirar() {
  grafico = null;
  pausar();
  vivo.destruir();
  el("conteudo").hidden = true;
  el("contagem").textContent = "";
  el("estado").textContent = "Este gráfico expirou. Gere a análise novamente.";
  chrome.storage.session.remove(chave);
}

for (const camada of CAMADAS) {
  const label = document.createElement("label");
  label.className = "opcao";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.value = camada.id;
  input.checked = ["incidente", "tag"].includes(camada.id);
  input.addEventListener("change", () => renderizar());
  label.append(input, document.createTextNode(camada.nome));
  el("vertices").insertBefore(label, el("vertices-nota"));
}
for (const campo of CAMPOS_COR) el("cor").append(opcao(campo.id, campo.nome));
for (const [tipo, nome] of Object.entries(TIPOS_LINO)) el("tipo").append(opcao(tipo, nome));
for (const [nome, rotulo, min, max, passo] of [
  ["repulsao", "Repulsão", 40, 900, 10],
  ["distancia", "Distância das arestas", 24, 180, 1],
  ["forcaAresta", "Força das arestas", 0.01, 0.35, 0.01],
  ["centro", "Força do centro", 0, 0.12, 0.002],
]) {
  const label = document.createElement("label");
  label.className = "campo";
  const input = document.createElement("input");
  input.type = "range";
  input.name = nome;
  input.min = min;
  input.max = max;
  input.step = passo;
  input.value = FORCAS_PADRAO[nome];
  input.addEventListener("input", () => aplicarFisica(fisica(), true));
  label.append(document.createTextNode(rotulo), input);
  el("fisica").insertBefore(label, el("restaurar"));
}
try { aplicarFisica({...FORCAS_PADRAO, ...JSON.parse(localStorage.getItem(armazenamento) || "{}")}, false); }
catch { aplicarFisica(FORCAS_PADRAO, false); }

for (const input of document.querySelectorAll('input[name="arestas"]')) input.addEventListener("change", () => renderizar());
el("cor").addEventListener("change", () => {
  if (!visao) return;
  const cores = colorir(visao.nos, el("cor").value, Date.now());
  visao = {...visao, ...cores};
  vivo.recolorir(cores.nos);
  pintarLegenda(cores.legenda);
});
el("ancora").addEventListener("change", () => {
  ancoraPreferida = el("ancora").value;
  renderizar();
});
el("busca").addEventListener("input", () => renderizar());
el("tipo").addEventListener("change", () => renderizar());
el("restaurar").addEventListener("click", () => aplicarFisica(FORCAS_PADRAO, true));
el("enquadrar").addEventListener("click", () => vivo.enquadrar());
el("linha").addEventListener("change", alternarLinha);
el("regua").addEventListener("input", () => { pausar(); atualizarVisao(); });
el("velocidade").addEventListener("input", () => { if (reproducao) { pausar(); reproduzir(); } });
el("play").addEventListener("click", () => { if (reproducao) pausar(); else reproduzir(); });

function reproduzir() {
  if (!el("linha").checked) {
    el("linha").checked = true;
    alternarLinha();
  }
  if (tempos.length < 2) return;
  if (Number(el("regua").value) >= tempos.length - 1) {
    el("regua").value = "0";
    atualizarVisao();
  }
  el("play").textContent = "Pausar";
  el("play").setAttribute("aria-pressed", "true");
  reproducao = setInterval(() => {
    const proximo = Number(el("regua").value) + 1;
    if (proximo >= tempos.length) { pausar(); return; }
    el("regua").value = String(proximo);
    atualizarVisao();
    if (proximo === tempos.length - 1) pausar();
  }, 1000 / Number(el("velocidade").value || 3));
}

try {
  grafico = (await chrome.storage.session.get(chave))[chave];
  if (!grafico || Date.now() - grafico.geradoEm >= 600000) expirar();
  else {
    el("busca").value = grafico.filtros?.busca || "";
    el("tipo").value = grafico.filtros?.tipo || "";
    el("conteudo").hidden = false;
    renderizar({enquadrar: true});
    setTimeout(expirar, Math.max(0, grafico.geradoEm + 600000 - Date.now()));
  }
} catch {
  el("estado").textContent = "Não consegui abrir o grafo. Gere a análise novamente.";
  el("contagem").textContent = "";
}
document.addEventListener("visibilitychange", () => { if (grafico && Date.now() - grafico.geradoEm >= 600000) expirar(); });
