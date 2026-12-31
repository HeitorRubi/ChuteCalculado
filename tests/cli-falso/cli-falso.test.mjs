// Uso: node --test tests/cli-falso/cli-falso.test.mjs
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const PASTA_ATUAL = dirname(fileURLToPath(import.meta.url))
const CAMINHO_MJS = join(PASTA_ATUAL, 'cli-falso.mjs')
const CAMINHO_CMD = join(PASTA_ATUAL, 'cli-falso.cmd')
const ESPERA_TRAVADO_MS = 300
const TEXTO_COM_ESPECIAIS = 'Aspas "duplas" e \'simples\', comercial &, %PATH%, acentuação\nsegunda linha'

function ambienteLimpo(extras = {}) {
  const env = { ...process.env }
  delete env.CLI_FALSO_MODO
  delete env.CLI_FALSO_RESPOSTA
  return { ...env, ...extras }
}

function rodarCli(argumentos, entrada, extrasEnv = {}) {
  return spawnSync(process.execPath, [CAMINHO_MJS, ...argumentos], {
    input: entrada,
    encoding: 'utf8',
    env: ambienteLimpo(extrasEnv),
    shell: false,
  })
}

test('modo certo devolve entrada com caracteres especiais e argumentos intactos', () => {
  const argumentos = ['-p', '--output-format', 'json']
  const resultado = rodarCli(argumentos, TEXTO_COM_ESPECIAIS)

  assert.equal(resultado.status, 0)
  const envelope = JSON.parse(resultado.stdout)
  assert.equal(envelope.type, 'result')
  assert.equal(envelope.is_error, false)

  const dados = JSON.parse(envelope.result)
  assert.equal(dados.pedido, TEXTO_COM_ESPECIAIS)
  assert.deepEqual(dados.argumentos, argumentos)
})

test('modo certo lê resposta pronta do arquivo em CLI_FALSO_RESPOSTA', (t) => {
  const pastaTemp = mkdtempSync(join(tmpdir(), 'cli-falso-'))
  t.after(() => rmSync(pastaTemp, { recursive: true, force: true }))
  const arquivoResposta = join(pastaTemp, 'resposta.txt')
  writeFileSync(arquivoResposta, 'resposta pronta com acento é & "aspas"', 'utf8')

  const resultado = rodarCli([], 'qualquer pedido', {
    CLI_FALSO_MODO: 'certo',
    CLI_FALSO_RESPOSTA: arquivoResposta,
  })

  assert.equal(resultado.status, 0)
  const envelope = JSON.parse(resultado.stdout)
  assert.equal(envelope.is_error, false)
  assert.equal(envelope.result, 'resposta pronta com acento é & "aspas"')
})

test('modo json-invalido imprime JSON quebrado e sai com código 0', () => {
  const resultado = rodarCli([], 'pedido', { CLI_FALSO_MODO: 'json-invalido' })

  assert.equal(resultado.status, 0)
  assert.throws(() => JSON.parse(resultado.stdout))
})

test('modo deslogado devolve erro de login e sai com código 1', () => {
  const resultado = rodarCli([], 'pedido', { CLI_FALSO_MODO: 'deslogado' })

  assert.equal(resultado.status, 1)
  const envelope = JSON.parse(resultado.stdout)
  assert.equal(envelope.type, 'result')
  assert.equal(envelope.is_error, true)
  assert.equal(envelope.result, 'Not logged in')
})

test('modo sem-cota devolve erro de limite e sai com código 1', () => {
  const resultado = rodarCli([], 'pedido', { CLI_FALSO_MODO: 'sem-cota' })

  assert.equal(resultado.status, 1)
  const envelope = JSON.parse(resultado.stdout)
  assert.equal(envelope.type, 'result')
  assert.equal(envelope.is_error, true)
  assert.equal(envelope.result, 'usage limit reached')
})

test('modo desconhecido escreve erro em stderr e sai com código 2', () => {
  const resultado = rodarCli([], 'pedido', { CLI_FALSO_MODO: 'inexistente' })

  assert.equal(resultado.status, 2)
  assert.match(resultado.stderr, /inexistente/)
})

test('modo travado lê a entrada, continua vivo e morre quando encerrado', async (t) => {
  const processo = spawn(process.execPath, [CAMINHO_MJS], {
    env: ambienteLimpo({ CLI_FALSO_MODO: 'travado' }),
    shell: false,
  })
  t.after(() => {
    if (processo.exitCode === null && processo.signalCode === null) processo.kill()
  })

  let saida = ''
  processo.stdout.on('data', (pedaco) => {
    saida += pedaco.toString('utf8')
  })

  processo.stdin.end('pedido que trava')
  await new Promise((resolver) => setTimeout(resolver, ESPERA_TRAVADO_MS))

  assert.equal(processo.exitCode, null)
  assert.equal(processo.signalCode, null)
  assert.equal(saida, '')

  const encerrou = new Promise((resolver) => processo.once('exit', resolver))
  processo.kill()
  await encerrou

  assert.ok(processo.exitCode !== null || processo.signalCode !== null)
})

test('atalho cli-falso.cmd repassa entrada, argumentos e saída no Windows', { skip: process.platform !== 'win32' }, () => {
  const argumentos = ['-p', '--output-format', 'json']
  const resultado = spawnSync('cmd.exe', ['/d', '/c', CAMINHO_CMD, ...argumentos], {
    input: TEXTO_COM_ESPECIAIS,
    encoding: 'utf8',
    env: ambienteLimpo(),
    shell: false,
  })

  assert.equal(resultado.status, 0)
  const envelope = JSON.parse(resultado.stdout)
  assert.equal(envelope.is_error, false)
  const dados = JSON.parse(envelope.result)
  assert.equal(dados.pedido, TEXTO_COM_ESPECIAIS)
  assert.deepEqual(dados.argumentos, argumentos)
})
