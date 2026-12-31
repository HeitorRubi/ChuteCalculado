// Abre o app de verdade, com dados temporários, e deixa o teste usar a tela. Quem monta o app é o scripts/testar.mjs
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as esperar } from 'node:timers/promises'
import WebDriver from 'webdriver'

const PRAZO_MS = 10_000
const PAUSA_MS = 20
const TELA_PRONTA = 'main'
const TAMANHO = { largura: 1100, altura: 720 }

const { CHUTE_APP: caminhoDoApp, CHUTE_CAPTURAS: pastaDasCapturas } = process.env

export function novaPastaDeDados(t) {
  const pasta = mkdtempSync(join(tmpdir(), 'chute-passeio-'))
  // o WebView2 solta os arquivos um pouco depois de fechar. Se não soltar, sobrou processo, e o teste falha aqui
  t.after(() => rm(pasta, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }))
  return pasta
}

export function iniciarProcesso(variaveis) {
  if (!caminhoDoApp) throw new Error('Rode pelo "npm run passeio": ele monta o app antes')
  const processo = spawn(caminhoDoApp, [], { env: { ...process.env, CHUTE_PASSEIO: '1', ...variaveis }, stdio: ['ignore', 'ignore', 'pipe'] })
  const saida = { erros: '', fim: once(processo, 'close').then(([codigo]) => codigo) }
  processo.stderr.on('data', (parte) => { saida.erros += parte })
  return { processo, saida }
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

async function esperarTela(navegador) {
  const estaPronta = `return !!document.querySelector(${JSON.stringify(TELA_PRONTA)}) && document.fonts.status === 'loaded' && [...document.images].every((i) => i.complete)`
  while (!(await navegador.executeScript(estaPronta, []))) await esperar(PAUSA_MS)
}

export async function abrirApp(t, dados) {
  const porta = await portaLivre()
  const comecou = performance.now()
  const app = iniciarProcesso({ CHUTE_DADOS: dados, TAURI_WEBDRIVER_PORT: String(porta) })
  t.after(() => app.processo.kill())
  const navegador = await noPrazo(conectar(porta, app), 'o app abrir')
  await noPrazo(esperarTela(navegador), 'a primeira tela aparecer')
  const abriuEmMs = Math.round(performance.now() - comecou)
  return {
    navegador,
    abriuEmMs,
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
