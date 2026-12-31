// Abre o app de verdade, com dados temporários, e deixa o teste usar a tela. Quem monta o app é o scripts/testar.mjs
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as esperar } from 'node:timers/promises'
import { promisify } from 'node:util'
import WebDriver from 'webdriver'

const PRAZO_MS = 10_000
const PAUSA_MS = 20
const DESENHAR_A_DICA_MS = 50
const OLHAR_A_REDE_MS = 6_000
const TELA_PRONTA = 'main'
const TAMANHO = { largura: 1100, altura: 720 }

const { CHUTE_APP: caminhoDoApp, CHUTE_CAPTURAS: pastaDasCapturas, CHUTE_REGISTROS: pastaDosRegistros } = process.env

const abertos = new Set()

export async function matar(app) {
  app.processo.kill('SIGKILL')
  await noPrazo(app.saida.fim, 'o app morrer')
}

// `erros` são os códigos que o teste provoca de propósito. Qualquer outro no registro é erro que ninguém tratou (QA6-05)
export function novaPastaDeDados(t, { erros = [] } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), 'chute-passeio-'))
  t.after(async () => {
    for (const app of abertos) if (app.dados === pasta) await matar(app)
    guardarRegistro(t.name, pasta, erros)
    // o WebView2 solta os arquivos um pouco depois de fechar. Se não soltar, sobrou processo, e o teste falha aqui
    await noPrazo(rm(pasta, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }), 'apagar a pasta do teste')
  })
  return pasta
}

export function iniciarProcesso(variaveis) {
  if (!caminhoDoApp) throw new Error('Rode pelo "npm run passeio": ele monta o app antes')
  const processo = spawn(caminhoDoApp, [], { env: { ...process.env, CHUTE_PASSEIO: '1', ...variaveis }, stdio: ['ignore', 'ignore', 'pipe'] })
  const saida = { erros: '', fim: once(processo, 'close').then(([codigo]) => codigo) }
  processo.stderr.on('data', (parte) => { saida.erros += parte })
  const app = { processo, saida, dados: variaveis.CHUTE_DADOS }
  abertos.add(app)
  saida.fim.then(() => abertos.delete(app))
  return app
}

export async function noPrazo(promessa, oque) {
  const relogio = new AbortController()
  const estouro = esperar(PRAZO_MS, null, { signal: relogio.signal }).then(() => { throw new Error(`${oque} não aconteceu em ${PRAZO_MS / 1000} s`) })
  try { return await Promise.race([promessa, estouro]) } finally { relogio.abort(); estouro.catch((erro) => { if (erro.name !== 'AbortError') throw erro }) }
}

// Pergunta de novo até a resposta valer, e devolve ela
export const esperarAte = (perguntar, oque) => noPrazo((async () => {
  for (;;) {
    const resposta = await perguntar()
    if (resposta) return resposta
    await esperar(PAUSA_MS)
  }
})(), oque)

async function portaLivre() {
  const servidor = createServer().listen(0, '127.0.0.1')
  await once(servidor, 'listening')
  const { port } = servidor.address()
  servidor.close()
  await once(servidor, 'close')
  return port
}

async function conectar(porta, { processo, saida }) {
  for (;;) {
    if (processo.exitCode !== null || processo.signalCode) throw new Error(`o app fechou sozinho ao abrir: ${saida.erros.trim() || `código ${processo.exitCode}`}`)
    const resposta = await fetch(`http://127.0.0.1:${porta}/status`).catch((erro) => ({ ok: false, erro }))
    if (resposta.ok) break
    await esperar(PAUSA_MS)
  }
  return WebDriver.newSession({ hostname: '127.0.0.1', port: porta, logLevel: 'error', capabilities: {} })
}

function esperarTela(navegador, tela, oque) {
  const estaPronta = `const tela = document.querySelector(${JSON.stringify(tela)}); return !!tela && getComputedStyle(tela).visibility === 'visible' && document.fonts.status === 'loaded' && [...document.images].every((i) => i.complete)`
  return esperarAte(() => navegador.executeScript(estaPronta, []), oque)
}

export async function abrirApp(dados, { tela = TELA_PRONTA } = {}) {
  const porta = await portaLivre()
  const comecou = performance.now()
  const app = iniciarProcesso({ CHUTE_DADOS: dados, TAURI_WEBDRIVER_PORT: String(porta) })
  const navegador = await noPrazo(conectar(porta, app), 'o app abrir')
  await esperarTela(navegador, tela, 'a primeira tela aparecer')
  const abriuEmMs = Math.round(performance.now() - comecou)
  const letraDoAparelho = await navegador.executeScript("return document.documentElement.style.getPropertyValue('--letra-do-aparelho')", [])
  // O tamanho de letra do Windows deste PC mudaria as medidas e as fotos
  await navegador.executeScript("document.documentElement.style.setProperty('--letra-do-aparelho', 1)", [])
  return {
    navegador,
    abriuEmMs,
    letraDoAparelho,
    dados,
    pid: app.processo.pid,
    esperarTela: (outra) => esperarTela(navegador, outra, `a tela ${outra} aparecer`),
    fotografar: (nome, largura) => fotografar(navegador, nome, largura),
    async fechar() {
      await navegador.closeWindow()
      return noPrazo(app.saida.fim, 'o app fechar')
    },
  }
}

// Tamanho fixo: a mesma tela gera sempre a mesma imagem
async function fotografar(navegador, nome, largura = TAMANHO.largura) {
  await navegador.setWindowRect(null, null, largura, TAMANHO.altura)
  // Automático segue o Windows deste PC, e a foto mudaria com ele
  await navegador.executeScript("if (document.documentElement.dataset.tema === 'automatico') document.documentElement.dataset.tema = 'claro'", [])
  await navegador.executeAsyncScript('const pronto = arguments[0]; requestAnimationFrame(() => requestAnimationFrame(() => pronto()))', [])
  const imagem = Buffer.from(await navegador.takeScreenshot(), 'base64')
  if (pastaDasCapturas) {
    mkdirSync(pastaDasCapturas, { recursive: true })
    writeFileSync(join(pastaDasCapturas, `${nome}.png`), imagem)
  }
  return imagem
}

export const lerRegistro = (dados) =>
  globSync('registros/*.jsonl', { cwd: dados }).sort().flatMap((nome) => readFileSync(join(dados, nome), 'utf8').split('\n').filter((linha) => linha.endsWith('}')).map((linha) => JSON.parse(linha)))

// O testar.mjs lê o índice: liga cada falha ao registro dela e decide o QA6-05
function guardarRegistro(teste, dados, esperados) {
  if (!pastaDosRegistros || !existsSync(join(dados, 'registros'))) return
  mkdirSync(pastaDosRegistros, { recursive: true })
  const nome = basename(dados)
  cpSync(join(dados, 'registros'), join(pastaDosRegistros, nome), { recursive: true })
  const naoTratados = lerRegistro(dados).filter((linha) => !linha.ok && !esperados.includes(linha.erro))
  appendFileSync(join(pastaDosRegistros, 'indice.jsonl'), `${JSON.stringify({ teste, pasta: `registros/${nome}`, naoTratados })}\n`)
}

export function mudarRelogio(dados, hora) {
  // de uma vez só, para o app nunca ler a hora pela metade
  writeFileSync(join(dados, 'relogio-novo.txt'), hora)
  renameSync(join(dados, 'relogio-novo.txt'), join(dados, 'relogio.txt'))
}

// Só leitura: o passeio confere o banco, e quem escreve nele é sempre o app
export function lerBanco(dados, sql) {
  const banco = new DatabaseSync(join(dados, 'chute.db'), { readOnly: true })
  try { return banco.prepare(sql).all().map((linha) => ({ ...linha })) } finally { banco.close() }
}

// Outro programa segura o banco: nada é guardado até chamar a função devolvida
export function ocuparBanco(dados) {
  const outro = new DatabaseSync(join(dados, 'chute.db'))
  outro.exec('BEGIN IMMEDIATE')
  return () => outro.close()
}

const rodar = async (programa, ...argumentos) => (await promisify(execFile)(programa, argumentos, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })).stdout

// O WebView2 trabalha em processos filhos do app, e é ele quem costuma chamar a internet
async function processosDoApp(pid) {
  const lista = (await rodar('powershell', '-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }')).trim().split(/\r?\n/).map((linha) => linha.split(' '))
  const doApp = new Set([String(pid)])
  for (let antes = 0; antes !== doApp.size;) {
    antes = doApp.size
    for (const [filho, pai] of lista) if (doApp.has(pai)) doApp.add(filho)
  }
  return doApp
}

// Endereço de fora de cada conexão, sem as deste PC e sem as que só esperam
export async function conexoesParaFora(pid) {
  const vistas = new Set()
  const fim = performance.now() + OLHAR_A_REDE_MS
  while (performance.now() < fim) {
    const [doApp, rede] = await Promise.all([processosDoApp(pid), rodar('netstat', '-ano')])
    for (const linha of rede.split('\n')) {
      const [, , outroLado, ...resto] = linha.trim().split(/\s+/)
      if (doApp.has(resto.at(-1)) && !/^(127\.|\[::1\]|0\.0\.0\.0:0|\[::\]:0|\*:\*)/.test(outroLado)) vistas.add(outroLado)
    }
  }
  return [...vistas]
}

// O monitor pode ser menor que o pedido, e a tela só sabe do tamanho novo um pouco depois
export async function mudarLargura({ navegador }, largura, altura = 800) {
  const [cabe] = await navegador.executeScript('return [Math.min(arguments[0], screen.availWidth)]', [largura])
  await navegador.setWindowRect(null, null, cabe, altura)
  await esperarAte(async () => Math.abs(await navegador.executeScript('return innerWidth', []) - cabe) <= 20, `a janela ficar com ${cabe} px`)
}

// Troca de tela pelo menu, e só volta com a troca já no registro: senão a linha dela se mistura com as do que o teste faz depois
export async function irPara({ navegador, dados }, titulo) {
  const vezesDesdeQueAbriu = (acao) => {
    const linhas = lerRegistro(dados)
    return linhas.slice(linhas.findLastIndex((linha) => linha.acao === 'abrir_dados')).filter((linha) => linha.acao === acao).length
  }
  const trocas = () => vezesDesdeQueAbriu('abrir_tela')
  // A abertura do app também é uma troca, para Início
  await esperarAte(trocas, 'a primeira tela entrar no registro')
  const antes = trocas()
  await navegador.executeScript('[...document.querySelectorAll("nav button")].find((b) => b.textContent === arguments[0]).click()', [titulo])
  const pronta = "return document.querySelector('nav [aria-current]')?.textContent === arguments[0]"
  await esperarAte(() => trocas() > antes && navegador.executeScript(pronta, [titulo]), `a tela ${titulo} abrir`)
  // A dica da tela depende de uma resposta do Rust: sem esperar, ela empurra o conteúdo no meio do teste
  await esperarAte(() => vezesDesdeQueAbriu('dicas_vistas'), 'as dicas serem lidas')
  await navegador.executeAsyncScript('setTimeout(arguments[1], arguments[0])', [DESENHAR_A_DICA_MS])
}

export async function clicarEEsperarAviso({ navegador }) {
  await navegador.executeScript("document.querySelector('.relatorio button').click()", [])
  return esperarAte(() => navegador.executeScript("const aviso = document.querySelector('[role=status]').textContent; return aviso !== 'Salvando…' && aviso", []), 'o aviso aparecer')
}
