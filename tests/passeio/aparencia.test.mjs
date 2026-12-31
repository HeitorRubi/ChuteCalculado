// Cores, tema e tamanho do texto em toda tela. Uso: npm run passeio
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { abrirApp, esperarAte, irPara, lerBanco, mudarLargura, lerRegistro, novaPastaDeDados, ocuparBanco } from './app.mjs'

const CORES = ['grafite', 'capa', 'clara']
const TEMAS = ['claro', 'escuro']
const CONTRASTE_MINIMO = 4.5
const LARGURA_MINIMA = 360
const LARGURA_DO_CELULAR = 320
const LETRA_DO_WINDOWS_NO_MAXIMO = 2

const rodar = (app, codigo, ...argumentos) => app.navegador.executeScript(codigo, argumentos)
const valendo = (app) => rodar(app, 'return { ...document.documentElement.dataset }')

async function abrirConfiguracoes(dados) {
  const app = await abrirApp(dados)
  await irPara(app, 'Configurações')
  return app
}

async function escolher(app, dados, nome) {
  const antes = lerRegistro(dados).length
  await rodar(app, 'document.querySelector(`input[aria-label="${arguments[0]}"]`).click()', nome)
  await esperarAte(() => lerRegistro(dados).length > antes, `a escolha "${nome}" ser guardada`)
}

// Roda na tela: cada texto à vista, com a cor dele e a do primeiro fundo pintado atrás
const TEXTOS_POUCO_LEGIVEIS = `
  const partes = (cor) => (cor.match(/[\\d.]+/g) ?? []).map(Number)
  const luz = (cor) => partes(cor).slice(0, 3).map((x) => x / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0)
  const pintado = (e) => { const [, , , alfa = 1] = partes(getComputedStyle(e).backgroundColor); return alfa > 0 }
  const fundoDe = (e) => { while (e && !pintado(e)) e = e.parentElement; return e ? getComputedStyle(e).backgroundColor : 'rgb(255, 255, 255)' }
  const comTexto = [...document.body.querySelectorAll('*')].filter((e) => !e.closest('[aria-hidden=true]') && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()))
  return comTexto.map((e) => {
    const [a, b] = [luz(getComputedStyle(e).color), luz(fundoDe(e))].sort((x, y) => y - x)
    return { texto: e.textContent.trim().slice(0, 40), contraste: (a + 0.05) / (b + 0.05) }
  })`

const CORTADOS = `return [...document.querySelectorAll('body, main, div, button, label, h1, h2, p, fieldset, section')]
  .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.tagName + ' ' + e.textContent.trim().slice(0, 40))`

test('M8_15 S0-10 QA1-32 cor e tema mudam na hora e continuam depois de fechar', async (t) => {
  const dados = novaPastaDeDados(t)
  const antes = await abrirConfiguracoes(dados)
  assert.deepEqual(await valendo(antes), { cor: 'grafite', tema: 'automatico', letra: 'normal' })
  const fundo = 'return getComputedStyle(document.body).backgroundColor'
  const comeco = await rodar(antes, fundo)
  for (const nome of ['Clara', 'Escuro']) await escolher(antes, dados, nome)
  assert.notEqual(await rodar(antes, fundo), comeco, 'escolheu, e a tela não mudou')
  await antes.fechar()

  const depois = await abrirConfiguracoes(dados)
  assert.deepEqual(await valendo(depois), { cor: 'clara', tema: 'escuro', letra: 'normal' })
  assert.deepEqual(await rodar(depois, "return [...document.querySelectorAll('input:checked')].map((i) => i.ariaLabel)"), ['Clara', 'Escuro', 'Normal'])
  await depois.fechar()
})

test('trocas rápidas guardam a última escolha', async (t) => {
  const dados = novaPastaDeDados(t)
  const app = await abrirConfiguracoes(dados)
  const antes = lerRegistro(dados).length
  const nomes = ['Azul da capa', 'Clara', 'Grafite', 'Azul da capa', 'Clara', 'Escuro', 'Claro', 'Azul da capa']
  await rodar(app, 'for (const nome of arguments[0]) document.querySelector(`input[aria-label="${nome}"]`).click()', nomes)
  await esperarAte(() => lerRegistro(dados).length >= antes + nomes.length, 'as escolhas serem guardadas')
  await app.fechar()
  assert.equal(lerRegistro(dados).length, antes + nomes.length, 'um clique guardou mais de uma vez')
  const [{ valor }] = lerBanco(dados, "SELECT valor FROM neste_aparelho WHERE chave = 'aparencia'")
  assert.deepEqual(JSON.parse(valor), { cor: 'capa', tema: 'claro', letra: 'normal' })
})

// O tamanho do texto fica no fim da tela: ali o aviso nasce fora da parte visível, e a tela tem que rolar até ele
for (const [jeito, opcao, grupo] of [['clique', 'Clara', 'Cores'], ['espaço', 'Muito grande', 'Tamanho do texto']]) test(`escolha que não foi guardada é tentada de novo com ${jeito} nela`, async (t) => {
  const dados = novaPastaDeDados(t, { erros: ['banco_DatabaseBusy'] })
  const app = await abrirConfiguracoes(dados)
  const soltarBanco = ocuparBanco(dados)
  await escolher(app, dados, opcao)
  const aviso = () => rodar(app, "return document.querySelector('[role=alert]')?.textContent")
  await esperarAte(aviso, 'o aviso aparecer')
  assert.match(await aviso(), /Clique nela de novo/)
  assert.ok(await rodar(app, "const r = document.querySelector('[role=alert]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight"), 'o aviso saiu fora da parte visível')
  assert.equal(await rodar(app, "return document.querySelector('[role=alert]').closest('fieldset').querySelector('legend').textContent"), grupo, 'o aviso não está junto do que foi clicado')
  if (grupo === 'Cores') await app.fotografar('aparencia-nao-guardou')
  await irPara(app, 'Início')
  await irPara(app, 'Configurações')
  assert.ok(await rodar(app, 'return document.querySelector(`input[aria-label="${arguments[0]}"]`).checked', opcao), 'ao voltar, a opção marcada não é a que está na tela')
  soltarBanco()
  if (jeito === 'clique') await escolher(app, dados, opcao)
  else await rodar(app, 'document.querySelector(`input[aria-label="${arguments[0]}"]`).dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }))', opcao)
  await esperarAte(async () => !(await aviso()), 'o aviso sumir')
  await app.fechar()
  assert.match(lerBanco(dados, "SELECT valor FROM neste_aparelho WHERE chave = 'aparencia'")[0].valor, opcao === 'Clara' ? /clara/ : /muito_grande/)
})

test('escolha que falha depois de sair da tela avisa onde a pessoa está, e de novo quando ela volta', async (t) => {
  const dados = novaPastaDeDados(t, { erros: ['banco_DatabaseBusy'] })
  const app = await abrirConfiguracoes(dados)
  const soltarBanco = ocuparBanco(dados)
  await rodar(app, "document.querySelector('input[aria-label=Clara]').click()")
  await irPara(app, 'Início')
  const aviso = () => rodar(app, "return document.querySelector('[role=alert]')?.textContent ?? ''")
  await esperarAte(aviso, 'o aviso aparecer em Início')
  assert.match(await aviso(), /Volte a Configurações/)
  await app.fotografar('aparencia-nao-guardou-fora')
  await irPara(app, 'Configurações')
  assert.match(await aviso(), /Clique nela de novo/)
  soltarBanco()
  await escolher(app, dados, 'Clara')
  await esperarAte(async () => !(await aviso()), 'o aviso sumir')
  await irPara(app, 'Início')
  assert.equal(await aviso(), '')
  await app.fechar()
  assert.match(lerBanco(dados, "SELECT valor FROM neste_aparelho WHERE chave = 'aparencia'")[0].valor, /clara/)
})

test('todo texto se lê nas três cores, no claro e no escuro', async (t) => {
  const app = await abrirConfiguracoes(novaPastaDeDados(t))
  for (const cor of CORES) {
    for (const tema of TEMAS) {
      await rodar(app, 'Object.assign(document.documentElement.dataset, arguments[0])', { cor, tema })
      const textos = await rodar(app, TEXTOS_POUCO_LEGIVEIS)
      assert.ok(textos.length > 5, 'quase nenhum texto foi medido')
      assert.deepEqual(textos.filter((x) => x.contraste < CONTRASTE_MINIMO), [], `${cor} ${tema}`)
      await app.fotografar(`aparencia-${cor}-${tema}`)
    }
  }
  await app.fechar()
})

test('na janela mais estreita, cada seletor continua numa linha só', async (t) => {
  const app = await abrirConfiguracoes(novaPastaDeDados(t))
  await mudarLargura(app, LARGURA_MINIMA)
  const linhas = await rodar(app, "return [...document.querySelectorAll('.opcoes')].map((o) => new Set([...o.querySelectorAll('label')].map((l) => l.offsetTop)).size)")
  assert.deepEqual(linhas, [1, 1, 1])
  await app.fechar()
})

test('S0-10 o tamanho do texto muda na hora e continua depois de fechar', async (t) => {
  const dados = novaPastaDeDados(t)
  const tamanho = "return getComputedStyle(document.querySelector('.relatorio button')).fontSize"
  const antes = await abrirConfiguracoes(dados)
  const normal = parseFloat(await rodar(antes, tamanho))
  await escolher(antes, dados, 'Muito grande')
  assert.equal(parseFloat(await rodar(antes, tamanho)), normal * 1.5)
  await antes.fechar()
  const depois = await abrirConfiguracoes(dados)
  assert.equal(parseFloat(await rodar(depois, tamanho)), normal * 1.5)
  await depois.fechar()
})

test('S0-09 com a letra do Windows no máximo, nas três cores, tudo se lê e nada fica cortado', async (t) => {
  const app = await abrirConfiguracoes(novaPastaDeDados(t))
  await rodar(app, "document.documentElement.style.setProperty('--letra-do-aparelho', arguments[0])", LETRA_DO_WINDOWS_NO_MAXIMO)
  assert.equal(await rodar(app, "return getComputedStyle(document.querySelector('.relatorio button')).fontSize"), '32px')
  for (const cor of CORES) {
    for (const tema of TEMAS) {
      await rodar(app, 'Object.assign(document.documentElement.dataset, arguments[0])', { cor, tema })
      assert.deepEqual((await rodar(app, TEXTOS_POUCO_LEGIVEIS)).filter((x) => x.contraste < CONTRASTE_MINIMO), [], `${cor} ${tema}`)
    }
  }
  assert.deepEqual(await rodar(app, CORTADOS), [])
  assert.ok(await rodar(app, 'return document.documentElement.scrollHeight <= innerHeight'), 'a janela inteira rola, além do conteúdo')
  await app.fotografar('aparencia-letra-200')
  await app.fechar()
})

test('na largura do celular, nenhuma opção quebra no meio da palavra', async (t) => {
  const app = await abrirConfiguracoes(novaPastaDeDados(t))
  await mudarLargura(app, LARGURA_MINIMA)
  await rodar(app, "document.querySelector('#root').style.width = arguments[0]", `${LARGURA_DO_CELULAR}px`)
  const partidas = await rodar(app, `return [...document.querySelectorAll('label > span:not(.amostra)')]
    .filter((s) => Math.round(s.offsetHeight / parseFloat(getComputedStyle(s).lineHeight)) > s.textContent.split(' ').length).map((s) => s.textContent)`)
  assert.deepEqual(partidas, [])
  for (const letra of ['normal', 'muito_grande']) {
    await rodar(app, 'document.documentElement.dataset.letra = arguments[0]', letra)
    assert.deepEqual(await rodar(app, CORTADOS), [], `letra ${letra}`)
  }
  await app.fechar()
})

test('o número da amostra tem o tamanho do rascunho onde cabe, e encolhe só onde não cabe', async (t) => {
  const app = await abrirConfiguracoes(novaPastaDeDados(t))
  await mudarLargura(app, LARGURA_MINIMA)
  const medir = (largura) => rodar(app, `document.querySelector('#root').style.width = arguments[0]
    const numero = document.querySelector('.amostra b'), texto = document.createRange()
    texto.selectNodeContents(numero)
    const sobra = numero.getBoundingClientRect().right - texto.getBoundingClientRect().right
    return { letra: parseFloat(getComputedStyle(numero).fontSize), cabe: sobra >= 0 }`, `${largura}px`)
  for (const largura of [390, 669]) assert.deepEqual(await medir(largura), { letra: 34, cabe: true }, `em ${largura} px`)
  const { letra, cabe } = await medir(LARGURA_DO_CELULAR)
  assert.ok(cabe && letra >= 18, `em ${LARGURA_DO_CELULAR} px: letra ${letra}, cabe ${cabe}`)
  await app.fechar()
})
