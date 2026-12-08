const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const origem = "https://dev217534.service-now.com";
const usuario = "a".repeat(32);
const batePonto = {id: "tag-ponto", tipo: "sistema", valor: "Bate-Ponto"};
const painelDados = {id: "tag-painel", tipo: "servico", valor: "Painel financeiro"};
const dados = [
  vinculo("1", batePonto, "2025-01-02 09:00:00", "Suporte N2", "1 - Crítica"),
  vinculo("2", batePonto, "2026-06-04 09:30:00", "Suporte N2", "4 - Baixa"),
  vinculo("3", painelDados, "", "", ""),
];

function vinculo(id, tag, abertoEm, grupo, prioridade) {
  return {
    id, tag,
    incidente: {id: id.repeat(32), numero: "DEMO00" + id, titulo: "Chamado sintético " + id,
      abertoEm, campos: {grupo, prioridade, estado: "Novo", categoria: "Software", ic: "Aplicação"}},
  };
}

async function prepararContexto(pasta) {
  const extensao = path.join(pasta, "extensao");
  const fonte = process.env.LINO_DIR || path.resolve(__dirname, "..");
  fs.cpSync(fonte, extensao, {recursive: true});
  const manifestPath = path.join(extensao, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  manifest.host_permissions = [origem + "/*"];
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  return chromium.launchPersistentContext(path.join(pasta, "perfil"), {
    channel: "chromium", executablePath: process.env.LINO_CHROMIUM || undefined, headless: true,
    args: ["--disable-extensions-except=" + extensao, "--load-extension=" + extensao],
  });
}

async function prepararServiceNow(contexto, lerDados) {
  await contexto.route(origem + "/**", async rota => {
    switch (new URL(rota.request().url()).pathname) {
      case "/api/global/lino/acesso":
        return rota.fulfill({json: {result: {usuario}}});
      case "/api/global/lino/grafo":
        return rota.fulfill({json: {result: {itens: lerDados(), proximo: null}}});
      case "/incident_list.do":
        return rota.fulfill({contentType: "text/html; charset=utf-8",
          body: '<meta charset="utf-8"><table id="incident_table"><tbody><tr><td><a href="/incident.do?sys_id=' +
            dados[0].incidente.id + '">DEMO001</a></td><td headers="short_description">Chamado sintético</td></tr></tbody></table>'});
      default:
        return rota.fulfill({status: 404, body: "Rota simulada ausente"});
    }
  });
  const worker = contexto.serviceWorkers()[0] || await contexto.waitForEvent("serviceworker");
  await worker.evaluate(async origem => {
    for (let tentativa = 0; tentativa < 100; tentativa++) {
      const scripts = await chrome.scripting.getRegisteredContentScripts();
      if (scripts.some(script => script.matches.includes(origem + "/*"))) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error("O Chrome não registrou o mascote para a origem simulada.");
  }, origem);
}

async function abrirGrafo(contexto, largura) {
  const pagina = await contexto.newPage();
  await pagina.setViewportSize({width: largura, height: 850});
  await pagina.goto(origem + "/incident_list.do");
  await pagina.getByRole("button", {name: "Abrir Lino", exact: true}).click();
  const painel = pagina.frameLocator('iframe[title="Controles do Lino"]');
  await painel.getByRole("navigation", {name: "Navegação do Lino"}).getByRole("button", {name: "Grafo", exact: true}).press("Enter");
  await painel.locator("#grafo").waitFor();
  assert(await painel.getByRole("button", {name: "Centralizar grafo"}).isVisible());
  return {pagina, painel};
}

async function expandirGrafo(contexto, painel, largura) {
  const aba = contexto.waitForEvent("page");
  await painel.getByRole("button", {name: "Expandir grafo", exact: true}).click();
  const expandida = await aba;
  await expandida.setViewportSize({width: largura, height: 850});
  await expandida.locator("#conteudo").waitFor();
  return expandida;
}

async function abrirComFiltro(contexto, largura) {
  const {pagina, painel} = await abrirGrafo(contexto, largura);
  await painel.getByRole("searchbox").fill("bate-ponto");
  await painel.locator("#tipo").selectOption("sistema");
  await painel.getByRole("button", {name: /Bate-Ponto/}).press("Enter");
  await painel.locator("#detalhe").waitFor();
  await painel.getByRole("button", {name: "Fechar detalhes", exact: true}).click();
  assert(await painel.locator("html").evaluate(html => html.scrollWidth <= html.clientWidth), "card compacto sem overflow");
  const expandida = await expandirGrafo(contexto, painel, largura);
  assert.equal(await expandida.getByRole("searchbox").inputValue(), "bate-ponto", "Expandir preserva a busca");
  assert.equal(await expandida.locator("#tipo").inputValue(), "sistema", "Expandir preserva o tipo");
  assert.deepEqual(await expandida.locator("#tags button").allTextContents(), ["Bate-Ponto2"]);
  assert(await expandida.locator("html").evaluate(html => html.scrollWidth <= html.clientWidth), "Expandir sem overflow");
  await pagina.close();
  return expandida;
}

async function verificarMapeamentoELinha(pagina) {
  const incidentes = pagina.getByRole("checkbox", {name: "Incidentes", exact: true});
  const grupo = pagina.getByRole("checkbox", {name: "Grupo de solução", exact: true});
  const ancora = pagina.locator("#ancora");
  const pertence = pagina.getByRole("radio", {name: "Pertence a", exact: true});
  assert(!(await grupo.isChecked()));
  assert.deepEqual(await ancora.locator("option").evaluateAll(opcoes => opcoes.map(opcao => opcao.value)), ["", "tag"]);
  await incidentes.uncheck();
  assert(await pertence.isDisabled());
  assert(await pagina.getByRole("radio", {name: "Aparecem juntos", exact: true}).isChecked());
  await incidentes.check();
  await pertence.check();

  const linha = pagina.getByRole("checkbox", {name: "Reproduzir pela abertura"});
  const regua = pagina.getByRole("slider", {name: "Régua"});
  await linha.check();
  assert.equal(await ancora.inputValue(), "grupo");
  await regua.press("End");
  await pagina.locator("#tags").getByRole("button", {name: /Bate-Ponto/}).press("Enter");
  assert.equal(await pagina.locator("#incidentes a").count(), 2);
  assert.match(await pagina.locator("#data-corrente").innerText(), /04\/06\/2026/);
  await regua.press("Home");
  assert.deepEqual(await pagina.locator("#incidentes a").allTextContents(), ["DEMO001 · Chamado sintético 1"]);

  await linha.uncheck();
  assert(!(await grupo.isChecked()));
  await pagina.getByRole("searchbox").fill("");
  await pagina.locator("#tipo").selectOption("");
  await linha.check();
  assert.equal(await pagina.locator("#data-corrente").innerText(), "Sem data de abertura");
  assert.deepEqual(await pagina.locator("#tags button").allTextContents(), ["Painel financeiro1"]);
  await pagina.getByRole("slider", {name: "Velocidade"}).press("Home");
  await pagina.getByRole("button", {name: "Reproduzir", exact: true}).click();
  await pagina.getByRole("button", {name: "Pausar", exact: true}).click();
  assert.equal(await pagina.getByRole("button", {name: "Reproduzir", exact: true}).getAttribute("aria-pressed"), "false");
}

async function verificarFisica(pagina) {
  const nomes = ["Repulsão", "Distância das arestas", "Força das arestas", "Força do centro"];
  const originais = [];
  const alterados = [];
  for (const nome of nomes) {
    const controle = pagina.getByRole("slider", {name: nome, exact: true});
    originais.push(await controle.inputValue());
    await controle.press("ArrowRight");
    alterados.push(await controle.inputValue());
  }
  assert(originais.every((valor, i) => valor !== alterados[i]));
  await pagina.reload();
  await pagina.locator("#conteudo").waitFor();
  const ler = () => Promise.all(nomes.map(nome => pagina.getByRole("slider", {name: nome, exact: true}).inputValue()));
  assert.deepEqual(await ler(), alterados);
  await pagina.getByRole("button", {name: "Restaurar padrão", exact: true}).click();
  assert.deepEqual(await ler(), originais);
}

function cargaDeTeste() {
  const tags = Array.from({length: 420}, (_, i) => ({id: "tag-" + i, valor: "Serviço " + i, tipo: "sistema"}));
  const vinculos = [];
  for (let i = 0; i < 1072; i++) {
    const incidente = {id: i.toString(16).padStart(32, "0"), numero: "SIM" + (i + 1),
      abertoEm: new Date(Date.UTC(2025, 0, 1) + i * 3600000).toISOString(), campos: {grupo: "N2 " + (i % 8)}};
    for (const salto of [0, 137, 251]) {
      const tag = tags[(i + salto) % tags.length];
      vinculos.push({id: i + "-" + salto, tag, incidente});
    }
  }
  return vinculos;
}

function medirQuadros(pagina) {
  return pagina.evaluate(() => new Promise(resolve => {
    const intervalos = [];
    let anterior;
    function quadro(agora) {
      if (anterior != null) intervalos.push(agora - anterior);
      anterior = agora;
      if (intervalos.length < 100) requestAnimationFrame(quadro);
      else {
        const medidos = intervalos.slice(5).sort((a, b) => a - b);
        resolve({p95ms: Math.round(medidos[Math.ceil(medidos.length * 0.95) - 1] * 10) / 10, quadros: medidos.length});
      }
    }
    requestAnimationFrame(quadro);
  }));
}

async function verificarCarga(contexto) {
  const {pagina, painel} = await abrirGrafo(contexto, 900);
  const expandida = await expandirGrafo(contexto, painel, 900);
  await pagina.close();
  await expandida.bringToFront();
  await expandida.getByRole("checkbox", {name: "Grupo de solução", exact: true}).check();
  assert.match(await expandida.locator("#contagem").innerText(), /^1500 nós/);
  const canvas = await expandida.locator("#grafo").boundingBox();
  const interacao = medirQuadros(expandida);
  await expandida.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
  await expandida.mouse.wheel(0, -260);
  await expandida.mouse.down();
  await expandida.mouse.move(canvas.x + canvas.width / 2 + 50, canvas.y + canvas.height / 2 + 40, {steps: 16});
  await expandida.mouse.up();
  const exploracao = await interacao;

  await expandida.getByRole("checkbox", {name: "Reproduzir pela abertura"}).check();
  await expandida.getByRole("slider", {name: "Régua"}).evaluate(regua => {
    regua.value = String(Number(regua.max) - 24);
    regua.dispatchEvent(new Event("input", {bubbles: true}));
  });
  await expandida.getByRole("slider", {name: "Velocidade"}).press("End");
  await expandida.getByRole("button", {name: "Reproduzir", exact: true}).click();
  const reproducao = await medirQuadros(expandida);
  assert(await expandida.getByRole("button", {name: "Pausar", exact: true}).isVisible());
  await expandida.getByRole("button", {name: "Pausar", exact: true}).click();
  console.log(JSON.stringify({nos: 1500, vinculos: 3216, arestasComAncoras: 4288, exploracao, reproducao}));
  await expandida.close();
}

async function testar() {
  const base = fs.realpathSync(os.tmpdir());
  const pasta = fs.mkdtempSync(path.join(base, "lino-grafo-mv3-"));
  let contexto;
  try {
    contexto = await prepararContexto(pasta);
    contexto.setDefaultTimeout(10000);
    let baseDeTeste = dados;
    await prepararServiceNow(contexto, () => baseDeTeste);
    for (const largura of [442, 900]) {
      const expandida = await abrirComFiltro(contexto, largura);
      await expandida.locator("#tags").getByRole("button", {name: /Bate-Ponto/}).press("Enter");
      await expandida.getByLabel("Cor", {exact: true}).selectOption("grupo");
      assert.equal(await expandida.locator("#detalhe").innerText(), "Bate-Ponto", "a cor preserva o nó selecionado");
      assert(await expandida.locator("#legenda").getByText("Suporte N2", {exact: true}).isVisible());
      if (largura === 900) {
        await verificarMapeamentoELinha(expandida);
        await verificarFisica(expandida);
      }
      await expandida.close();
    }
    console.log("MV3 grafo: filtros, teclado, cor, mapeamento, cronologia, física e larguras de 442/900 px.");
    if (process.env.LINO_CARGA === "1") {
      baseDeTeste = cargaDeTeste();
      await verificarCarga(contexto);
    }
  } finally {
    await contexto?.close();
    const destino = fs.realpathSync(pasta);
    if (path.dirname(destino) === base && path.basename(destino).startsWith("lino-grafo-mv3-")) {
      fs.rmSync(destino, {recursive: true, force: true, maxRetries: 3});
    }
  }
}

testar().catch(erro => {console.error(erro); process.exitCode = 1;});
