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

async function prepararServiceNow(contexto) {
  await contexto.route(origem + "/**", async rota => {
    switch (new URL(rota.request().url()).pathname) {
      case "/api/global/lino/acesso":
        return rota.fulfill({json: {result: {usuario}}});
      case "/api/global/lino/grafo":
        return rota.fulfill({json: {result: {itens: dados, proximo: null}}});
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

async function abrirComFiltro(contexto, largura) {
  const pagina = await contexto.newPage();
  await pagina.setViewportSize({width: largura, height: 850});
  await pagina.goto(origem + "/incident_list.do");
  await pagina.getByRole("button", {name: "Abrir Lino", exact: true}).click();
  const painel = pagina.frameLocator('iframe[title="Controles do Lino"]');
  await painel.getByRole("navigation", {name: "Navegação do Lino"}).getByRole("button", {name: "Grafo", exact: true}).press("Enter");
  await painel.locator("#grafo").waitFor();
  assert(await painel.getByRole("button", {name: "Centralizar grafo"}).isVisible());
  await painel.getByRole("searchbox").fill("bate-ponto");
  await painel.locator("#tipo").selectOption("sistema");
  await painel.getByRole("button", {name: /Bate-Ponto/}).press("Enter");
  await painel.locator("#detalhe").waitFor();
  await painel.getByRole("button", {name: "Fechar detalhes", exact: true}).click();
  assert(await painel.locator("html").evaluate(html => html.scrollWidth <= html.clientWidth), "card compacto sem overflow");
  const aba = contexto.waitForEvent("page");
  await painel.getByRole("button", {name: "Expandir grafo", exact: true}).click();
  const expandida = await aba;
  await expandida.setViewportSize({width: largura, height: 850});
  await expandida.locator("#conteudo").waitFor();
  assert.equal(await expandida.getByRole("searchbox").inputValue(), "bate-ponto", "Expandir preserva a busca");
  assert.equal(await expandida.locator("#tipo").inputValue(), "sistema", "Expandir preserva o tipo");
  assert.deepEqual(await expandida.locator("#tags button").allTextContents(), ["Bate-Ponto2"]);
  assert(await expandida.locator("html").evaluate(html => html.scrollWidth <= html.clientWidth), "Expandir sem overflow");
  await pagina.close();
  return expandida;
}

async function testar() {
  const base = fs.realpathSync(os.tmpdir());
  const pasta = fs.mkdtempSync(path.join(base, "lino-grafo-mv3-"));
  let contexto;
  try {
    contexto = await prepararContexto(pasta);
    contexto.setDefaultTimeout(10000);
    await prepararServiceNow(contexto);
    for (const largura of [442, 900]) {
      const expandida = await abrirComFiltro(contexto, largura);
      await expandida.locator("#tags").getByRole("button", {name: /Bate-Ponto/}).press("Enter");
      await expandida.getByLabel("Cor", {exact: true}).selectOption("grupo");
      assert.equal(await expandida.locator("#detalhe").innerText(), "Bate-Ponto", "a cor preserva o nó selecionado");
      assert(await expandida.locator("#legenda").getByText("Suporte N2", {exact: true}).isVisible());
      await expandida.close();
    }
    console.log("MV3 grafo: filtro, teclado, expansão e larguras de 442/900 px.");
  } finally {
    await contexto?.close();
    const destino = fs.realpathSync(pasta);
    if (path.dirname(destino) === base && path.basename(destino).startsWith("lino-grafo-mv3-")) {
      fs.rmSync(destino, {recursive: true, force: true, maxRetries: 3});
    }
  }
}

testar().catch(erro => {console.error(erro); process.exitCode = 1;});
