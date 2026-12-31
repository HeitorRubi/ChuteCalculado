// O menu e o que toda tela tem que respeitar em cada tamanho. Uso: npm run passeio
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as esperar } from 'node:timers/promises'
import { abrirApp, esperarAte, irPara, lerBanco, lerRegistro, mudarLargura, novaPastaDeDados, ocuparBanco } from './app.mjs'

const TITULOS = { Início: 'ChuteCalculado', Configurações: 'Configurações' }
const LARGURA_MINIMA_DA_JANELA = 360
const ALTURA_DE_CELULAR_PEQUENO = 640
const CELULAR = { toque: 40, letra: 12 }
// O Windows no máximo junto com "Muito grande"
const MAIOR_LETRA = 3
const ESPACO_MINIMO = 8

const rodar = (app, codigo, ...argumentos) => app.navegador.executeScript(codigo, argumentos)
const lerTelas = (app) => rodar(app, "return [...document.querySelectorAll('nav button')].map((b) => b.textContent)")
const ondeEsta = (app) => rodar(app, "const n = document.querySelector('nav').getBoundingClientRect(), m = document.querySelector('main').getBoundingClientRect(); return n.right <= m.left ? 'esquerda' : n.top >= m.bottom ? 'embaixo' : 'por cima'")

// Abaixo da largura mínima da janela do Windows, quem encolhe é o conteúdo
async function abrirNaLargura(app, largura) {
  await mudarLargura(app, Math.max(largura, LARGURA_MINIMA_DA_JANELA))
  await rodar(app, "document.querySelector('#root').style.width = arguments[0]", largura < LARGURA_MINIMA_DA_JANELA ? `${largura}px` : '')
}

const SOBRANDO = `const limite = document.querySelector('#root').getBoundingClientRect().right
  return [...document.querySelectorAll('#root, #root *')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' || e.getBoundingClientRect().right > limite + 1).map((e) => e.tagName + '.' + e.className)`

test('S0-03 QA4-07 sem nenhuma IA configurada, cada item do menu abre a tela dele', async (t) => {
  const app = await abrirApp(novaPastaDeDados(t))
  assert.deepEqual(await lerTelas(app), Object.keys(TITULOS))
  for (const [tela, titulo] of Object.entries(TITULOS)) {
    await irPara(app, tela)
    assert.equal(await rodar(app, "return document.querySelector('h1').textContent"), titulo)
    await app.fotografar(`tela-${tela.normalize('NFD').replace(/[^\w]/g, '').toLowerCase()}`)
  }
  await app.fechar()
})

test('S0-16 QA3-02 de 320 a 1920 px nada passa da largura, e o menu fica à esquerda no computador e embaixo no celular', async (t) => {
  const app = await abrirApp(novaPastaDeDados(t))
  for (const [largura, lugar] of [[320, 'embaixo'], [360, 'embaixo'], [780, 'embaixo'], [830, 'esquerda'], [900, 'esquerda'], [1920, 'esquerda']]) {
    await abrirNaLargura(app, largura)
    assert.equal(await ondeEsta(app), lugar, `${largura} px`)
    // Normal e em 200%. No computador, também a maior de todas
    for (const letra of lugar === 'embaixo' ? [1, 2] : [1, 2, MAIOR_LETRA]) {
      await rodar(app, "document.documentElement.style.setProperty('--letra-do-aparelho', arguments[0])", letra)
      for (const tela of Object.keys(TITULOS)) {
        await irPara(app, tela)
        assert.deepEqual(await rodar(app, SOBRANDO), [], `${tela} em ${largura} px, letra ${letra}`)
      }
    }
  }
  await app.fechar()
})

test('S0-17 no celular todo botão é bom para o dedo, e nenhuma letra é pequena demais', async (t) => {
  const app = await abrirApp(novaPastaDeDados(t))
  await abrirNaLargura(app, 320)
  for (const tela of Object.keys(TITULOS)) {
    await irPara(app, tela)
    const pequenos = await rodar(app, `const { toque, letra } = arguments[0]
      const botoes = [...document.querySelectorAll('button, label, a')].filter((b) => { const r = b.getBoundingClientRect(); return Math.min(r.width, r.height) < toque })
      const letras = [...document.querySelectorAll('#root *')].filter((e) => !e.closest('[aria-hidden]') && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && parseFloat(getComputedStyle(e).fontSize) < letra)
      return [...botoes, ...letras].map((e) => e.textContent)`, CELULAR)
    assert.deepEqual(pequenos, [], tela)
  }
  await app.fechar()
})

test('S0-13 clicar ou apertar Enter no menu mantém o foco no botão', async (t) => {
  const app = await abrirApp(novaPastaDeDados(t))
  const focado = () => rodar(app, 'return document.activeElement.textContent')
  const botao = (n) => app.navegador.findElement('css selector', `nav button:nth-of-type(${n})`).then((e) => Object.values(e)[0])
  await app.navegador.elementClick(await botao(2))
  assert.equal(await focado(), 'Configurações')
  await app.navegador.elementSendKeys(await botao(1), '\uE007')
  assert.equal(await rodar(app, "return document.querySelector('h1').textContent"), TITULOS.Início, 'o Enter não abriu a tela')
  assert.equal(await focado(), 'Início')
  await irPara(app, 'Configurações')
  assert.equal(await focado(), 'Início', 'a troca de tela tirou o foco de quem estava com ele')
  await app.fechar()
})

const clicarEm = (app, ...nomes) => rodar(app, 'for (const nome of arguments[0]) [...document.querySelectorAll("main button")].find((b) => b.textContent === nome).click()', nomes)
const temBotao = (app, nome) => rodar(app, 'return [...document.querySelectorAll("main button")].some((b) => b.textContent === arguments[0])', nome)

test('M8_16 a dica some no "Entendi", continua sumida depois de fechar e volta quando a pessoa pede', async (t) => {
  const dados = novaPastaDeDados(t)
  const antes = await abrirApp(dados)
  await irPara(antes, 'Configurações')
  await esperarAte(() => temBotao(antes, 'Entendi'), 'a dica aparecer')
  await clicarEm(antes, 'Entendi')
  await esperarAte(() => lerRegistro(dados).at(-1).acao === 'guardar_dicas_vistas', 'o Entendi ser guardado')
  assert.equal(await temBotao(antes, 'Entendi'), false)
  assert.equal(await rodar(antes, 'return document.activeElement.tagName'), 'MAIN', 'quem usa o teclado perdeu o lugar')
  await antes.fechar()

  const depois = await abrirApp(dados)
  await irPara(depois, 'Configurações')
  assert.equal(await temBotao(depois, 'Entendi'), false, 'a dica já lida voltou sozinha')
  await clicarEm(depois, 'Ver as dicas de novo')
  assert.equal(await temBotao(depois, 'Entendi'), true)
  await depois.fechar()
})

const BOTOES_COBERTOS = `return [...document.querySelectorAll('button')].filter((b) => {
    b.scrollIntoView({ block: 'nearest' })
    const r = b.getBoundingClientRect()
    return !b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  }).map((b) => b.textContent)`

const lerAviso = (app) => rodar(app, "return document.querySelector('.aviso-de-baixo').textContent")
const esperarAviso = (app, frase) => esperarAte(async () => (await lerAviso(app)) === frase, `o aviso "${frase}"`)
// O aviso fica 6 s na tela
const QUASE_O_TEMPO_DO_AVISO_MS = 4_000
const AVISO = {
  voltaram: 'As dicas voltaram.',
  voltaramSemGuardar: 'As dicas voltaram, mas não consegui guardar. Clique de novo.',
  entendiSemGuardar: 'Não consegui guardar. Esta dica pode aparecer de novo.',
}

test('S0-18 o aviso de baixo não cobre nenhum botão', async (t) => {
  const app = await abrirApp(novaPastaDeDados(t))
  await irPara(app, 'Configurações')
  for (const largura of [360, 1100]) {
    await abrirNaLargura(app, largura)
    await clicarEm(app, 'Ver as dicas de novo')
    await esperarAviso(app, AVISO.voltaram)
    assert.deepEqual(await rodar(app, BOTOES_COBERTOS), [], `${largura} px`)
    await app.fotografar(`aviso-de-baixo-${largura}`, largura)
  }
  await app.fechar()
})

test('S0-18 com a maior letra possível, o aviso mais comprido ainda deixa clicar em tudo', async (t) => {
  const dados = novaPastaDeDados(t, { erros: ['banco_DatabaseBusy'] })
  const app = await abrirApp(dados)
  await irPara(app, 'Configurações')
  await mudarLargura(app, LARGURA_MINIMA_DA_JANELA, ALTURA_DE_CELULAR_PEQUENO)
  await rodar(app, "document.documentElement.style.setProperty('--letra-do-aparelho', arguments[0])", MAIOR_LETRA)
  const soltarBanco = ocuparBanco(dados)
  await clicarEm(app, 'Ver as dicas de novo')
  await esperarAviso(app, AVISO.voltaramSemGuardar)
  assert.deepEqual(await rodar(app, BOTOES_COBERTOS), [])
  assert.ok(await rodar(app, "return document.querySelector('nav').getBoundingClientRect().bottom <= innerHeight"), 'o menu saiu da janela')
  soltarBanco()
  await app.fechar()
})

test('S0-18 o aviso diz o que não foi guardado, e sai assim que o clique seguinte é guardado', async (t) => {
  const dados = novaPastaDeDados(t, { erros: ['banco_DatabaseBusy'] })
  const app = await abrirApp(dados)
  await irPara(app, 'Configurações')
  const soltarBanco = ocuparBanco(dados)
  await clicarEm(app, 'Entendi')
  await esperarAviso(app, AVISO.entendiSemGuardar)
  await clicarEm(app, 'Ver as dicas de novo')
  await esperarAviso(app, AVISO.voltaramSemGuardar)
  const apareceu = performance.now()
  soltarBanco()
  await clicarEm(app, 'Entendi')
  await esperarAviso(app, '')
  assert.ok(performance.now() - apareceu < QUASE_O_TEMPO_DO_AVISO_MS, 'guardou, e o aviso só saiu quando o tempo dele acabou')
  assert.ok(lerRegistro(dados).at(-1).ok, 'o Entendi não foi guardado')
  await app.fechar()
})

test('S0-18 o aviso some sozinho, e um clique novo conta o tempo dele do começo', async (t) => {
  const app = await abrirApp(novaPastaDeDados(t))
  await irPara(app, 'Configurações')
  await clicarEm(app, 'Ver as dicas de novo')
  await esperarAviso(app, AVISO.voltaram)
  await esperar(QUASE_O_TEMPO_DO_AVISO_MS)
  await clicarEm(app, 'Ver as dicas de novo')
  await esperar(QUASE_O_TEMPO_DO_AVISO_MS)
  assert.equal(await lerAviso(app), AVISO.voltaram)
  await esperarAviso(app, '')
  await app.fechar()
})

test('dois cliques rápidos nas dicas guardam o último', async (t) => {
  const dados = novaPastaDeDados(t)
  const app = await abrirApp(dados)
  await irPara(app, 'Configurações')
  await clicarEm(app, 'Entendi', 'Ver as dicas de novo')
  await esperarAte(() => lerRegistro(dados).filter((l) => l.acao === 'guardar_dicas_vistas').length === 2, 'os dois cliques serem guardados')
  await app.fechar()
  assert.deepEqual(lerBanco(dados, "SELECT valor FROM neste_aparelho WHERE chave = 'dicas_vistas'"), [{ valor: '[]' }])
})

test('tela que quebra sai sozinha: o menu continua, o registro diz qual foi, e tentar de novo traz ela de volta', async (t) => {
  const dados = novaPastaDeDados(t, { erros: ['tela_quebrou'] })
  const app = await abrirApp(dados)
  // Estraga só o desenho da amostra das cores, que tem cinco quadradinhos
  await rodar(app, `const certo = Array.prototype.map
    window.consertar = () => { Array.prototype.map = certo }
    Array.prototype.map = function (...a) { if (this.length === 5 && this[4] === 5) throw new Error('quebrou de propósito'); return certo.apply(this, a) }`)
  await irPara(app, 'Configurações')
  const titulo = () => rodar(app, "return document.querySelector('h1').textContent")
  assert.equal(await titulo(), 'Esta tela teve um problema')
  await esperarAte(() => lerRegistro(dados).some((l) => l.acao === 'tela_quebrou' && l.tela === 'configuracoes'), 'a quebra entrar no registro')
  await app.fotografar('tela-que-quebrou')
  const espaco = await rodar(app, "return document.querySelector('.quebrada > button').getBoundingClientRect().top - document.querySelector('.quebrada > p').getBoundingClientRect().bottom")
  assert.ok(espaco >= ESPACO_MINIMO, `o botão está a ${espaco} px do texto`)
  await irPara(app, 'Início')
  assert.equal(await titulo(), TITULOS.Início)
  await irPara(app, 'Configurações')
  await rodar(app, 'consertar()')
  await clicarEm(app, 'Tentar de novo')
  assert.equal(await titulo(), 'Configurações')
  await app.fechar()
})
