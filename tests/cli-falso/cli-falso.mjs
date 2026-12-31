// Formato do envelope é provisório; a onda 44 acerta com o CLI real.
import { readFileSync } from 'node:fs'

const INTERVALO_ESPERA_MS = 60_000
const CODIGO_ERRO_CLI = 1
const CODIGO_MODO_DESCONHECIDO = 2

const MODOS_VALIDOS = new Set(['certo', 'json-invalido', 'deslogado', 'sem-cota', 'travado'])

async function lerEntrada() {
  const pedacos = []
  for await (const pedaco of process.stdin) pedacos.push(pedaco)
  return Buffer.concat(pedacos).toString('utf8')
}

function escreverEnvelope(texto, ehErro) {
  const envelope = { type: 'result', is_error: ehErro, result: texto }
  process.stdout.write(`${JSON.stringify(envelope)}\n`)
}

function textoDeResposta(pedido) {
  const caminhoResposta = process.env.CLI_FALSO_RESPOSTA
  if (caminhoResposta) return readFileSync(caminhoResposta, 'utf8')
  return JSON.stringify({ pedido, argumentos: process.argv.slice(2) })
}

async function executar() {
  const modo = process.env.CLI_FALSO_MODO || 'certo'
  if (!MODOS_VALIDOS.has(modo)) {
    process.stderr.write(`Modo desconhecido em CLI_FALSO_MODO: ${modo}\n`)
    process.exitCode = CODIGO_MODO_DESCONHECIDO
    return
  }

  const pedido = await lerEntrada()

  if (modo === 'certo') {
    escreverEnvelope(textoDeResposta(pedido), false)
    return
  }
  if (modo === 'json-invalido') {
    process.stdout.write('{"type":"result","is_error":false,"result":"cortado')
    return
  }
  if (modo === 'deslogado') {
    escreverEnvelope('Not logged in', true)
    process.exitCode = CODIGO_ERRO_CLI
    return
  }
  if (modo === 'sem-cota') {
    escreverEnvelope('usage limit reached', true)
    process.exitCode = CODIGO_ERRO_CLI
    return
  }
  if (modo === 'travado') {
    setInterval(() => {}, INTERVALO_ESPERA_MS)
  }
}

executar()
