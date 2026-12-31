// Uso: npm run passeio
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { abrirApp, iniciarProcesso, noPrazo, novaPastaDeDados } from './app.mjs'

const MAXIMO_PARA_ABRIR_MS = 3_000
const { identifier: identificador } = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const PASTAS_REAIS = [process.env.LOCALAPPDATA, process.env.APPDATA].filter(Boolean).map((p) => join(p, identificador))

const retrato = (pasta) => (existsSync(pasta) ? readdirSync(pasta, { recursive: true }).map((nome) => `${nome} ${statSync(join(pasta, nome)).mtimeMs}`) : null)

test('QA6-01 o app abre em até 3 segundos, mostra a tela e fecha sozinho', async (t) => {
  const app = await abrirApp(t, novaPastaDeDados(t))
  await app.fotografar('inicio')
  assert.equal(await app.fechar(), 0, 'o app fechou com erro')
  assert.ok(app.abriuEmMs <= MAXIMO_PARA_ABRIR_MS, `levou ${app.abriuEmMs} ms para abrir`)
})

test('S0-01 o app só grava na pasta indicada', async (t) => {
  const antes = PASTAS_REAIS.map(retrato)
  const dados = novaPastaDeDados(t)
  const app = await abrirApp(t, dados)
  await app.fechar()
  assert.ok(existsSync(join(dados, 'webview')), 'o WebView2 não gravou na pasta indicada')
  assert.deepEqual(PASTAS_REAIS.map(retrato), antes, 'algo mudou na pasta real da pessoa')
})

test('S0-01 o app do passeio se recusa a abrir sem a pasta indicada', async (t) => {
  const { processo, saida } = iniciarProcesso({ CHUTE_DADOS: '' })
  t.after(() => processo.kill())
  assert.notEqual(await noPrazo(saida.fim, 'o app recusar'), 0)
  assert.match(saida.erros, /CHUTE_DADOS/)
})

test('a mesma tela gera sempre a mesma imagem', async (t) => {
  const fotos = []
  for (let vez = 0; vez < 2; vez++) {
    const app = await abrirApp(t, novaPastaDeDados(t))
    fotos.push(await app.fotografar('inicio'))
    await app.fechar()
  }
  assert.ok(fotos[0].equals(fotos[1]), 'duas aberturas seguidas deram imagens diferentes')
})
