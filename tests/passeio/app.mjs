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

async function esperarTela(navegador, tela) {
  const estaPronta = `const tela = document.querySelector(${JSON.stringify(tela)}); return !!tela && getComputedStyle(tela).visibility === 'visible' && document.fonts.status === 'loaded' && [...document.images].every((i) => i.complete)`
  while (!(await navegador.executeScript(estaPronta, []))) await esperar(PAUSA_MS)
}

export async function abrirApp(dados, { tela = TELA_PRONTA } = {}) {
  const porta = await portaLivre()
  const comecou = performance.now()
  const app = iniciarProcesso({ CHUTE_DADOS: dados, TAURI_WEBDRIVER_PORT: String(porta) })
  const navegador = await noPrazo(conectar(porta, app), 'o app abrir')
  await noPrazo(esperarTela(navegador, tela), 'a primeira tela aparecer')
  const abriuEmMs = Math.round(performance.now() - comecou)
  return {
    navegador,
    abriuEmMs,
    pid: app.processo.pid,
    esperarTela: (outra) => noPrazo(esperarTela(navegador, outra), `a tela ${outra} aparecer`),
    fotografar: (nome) => fotografar(navegador, nome),
    async fechar() {
      await navegador.closeWindow()
      return noPrazo(app.saida.fim, 'o app fechar')
    },
  }
}

// Tamanho fixo: a mesma tela gera sempre a mesma imagem
async function fotografar(navegador, nome) {
  await navegador.setWindowRect(null, null, TAMANHO.largura, TAMANHO.altura)
  await navegador.executeAsyncScript('const pronto = arguments[0]; requestAnimationFrame(() => requestAnimationFrame(() => pronto()))', [])
  const imagem = Buffer.from(await navegador.takeScreenshot(), 'base64')
  if (pastaDasCapturas) {
    mkdirSync(pastaDasCapturas, { recursive: true })
    writeFileSync(join(pastaDasCapturas, `${nome}.png`), imagem)
  }
  return imagem
}

export const lerRegistro = (dados) =>
  globSync('registros/*.jsonl', { cwd: dados }).sort().flatMap((nome) => readFileSync(join(dados, nome), 'utf8').split('\n').filter(Boolean).map((linha) => JSON.parse(linha)))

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

export async function clicarEEsperarAviso({ navegador }) {
  await navegador.executeScript("document.querySelector('.relatorio button').click()", [])
  const ler = () => navegador.executeScript("return document.querySelector('[role=status]').textContent", [])
  return noPrazo((async () => { for (;;) { const aviso = await ler(); if (aviso && aviso !== 'Salvando…') return aviso; await esperar(PAUSA_MS) } })(), 'o aviso aparecer')
}
