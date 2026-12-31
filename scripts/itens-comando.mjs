// Os itens `comando` de docs/qa.md, decididos por programa. Quem chama é o testar.mjs, na rodada do QA
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { provarNoCodigoAntigo } from './codigo-antigo.mjs'

const LIMITE_LINHAS_CAUSA = 20
const LIMITE_SAIDA = 10 * 1024 * 1024
const PASTAS_TESTES = ['src', 'src-tauri', 'tests', 'scripts']
const PROPRIOS = new Set(['scripts/itens-comando.mjs', 'scripts/itens-comando.test.mjs'])
const EXTENSOES_CODIGO = /\.(rs|[cm]?[jt]sx?)$/
const IGNORAR_PASTA = /(?:^|\/)(?:node_modules|target|dist|gen)\//

const REGRA_DESLIGADA = /\ballow\s*\([^)]*\bclippy::(?:unwrap_used|expect_used|too_many_\w+)|eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck/g
// `{ skip: condição }` pode: é o teste que só existe em um sistema, e o testar.mjs mostra quando ele pula
const TESTE_DESLIGADO = new RegExp(
  '^\\s*(?:' +
    '(?:#\\[test\\]\\s*)?#\\[ignore\\b|' +
    '(?:await\\s+)?(?:\\w+\\.)?(?:test|it|describe)\\.(?:skip|todo|only)\\b|' +
    '(?:await\\s+)?(?:\\w+\\.)?(?:test|it|describe)\\s*\\([^\\n]*\\{\\s*(?:skip|todo)\\s*:\\s*(?:true|[\'\"`])' +
  ')',
  'gm',
)
const TESTE_RUST = /#\[(?:\w+::)?test\](?:\s*#\[[^\]]*\])*\s*(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/g
const TESTE_JS = /^\s*(?:(?:await\s+)?(?:\w+\.)?)?(?:test|it)(?:\.(?:skip|todo|only))?\(\s*(['"`])((?:\\.|(?!\1)[^\\\n])+)\1/gm

const normalizar = (caminho) => caminho.replaceAll('\\', '/')
const textoUnix = (texto) => texto.replaceAll('\r\n', '\n')
const lerTexto = (arquivo) => textoUnix(readFileSync(arquivo, 'utf8'))

export const ultimasLinhas = (texto, limite = LIMITE_LINHAS_CAUSA) =>
  textoUnix(texto).trim().split('\n').slice(-limite).join('\n')

function localizarPadrao(arquivos, padrao) {
  const achados = []
  for (const [arquivo, codigo] of Object.entries(arquivos)) {
    const texto = textoUnix(codigo)
    for (const achado of texto.matchAll(padrao)) {
      const linha = texto.slice(0, achado.index).split('\n').length
      achados.push(`${normalizar(arquivo)}:${linha}: ${achado[0].trim().replace(/\s+/g, ' ')}`)
    }
  }
  return achados
}

export const regrasDesligadas = (arquivos) => localizarPadrao(arquivos, REGRA_DESLIGADA)
export const testesDesligados = (arquivos) => localizarPadrao(arquivos, TESTE_DESLIGADO)

export function nomesDeTestes(codigo) {
  const texto = textoUnix(codigo)
  const rust = [...texto.matchAll(TESTE_RUST)].map(([, nome]) => nome)
  const js = [...texto.matchAll(TESTE_JS)].map(([, , nome]) => nome)
  return [...rust, ...js]
}

export function testesSumidos(antes, agora) {
  const atuais = new Set(Object.values(agora).flatMap(nomesDeTestes))
  const antigos = [...new Set(Object.values(antes).flatMap(nomesDeTestes))]
  return antigos.filter((nome) => !atuais.has(nome))
}

export function bugsCorrigidos(texto) {
  const secao = textoUnix(texto).split(/^## /m).find((parte) => parte.startsWith('Bugs corrigidos\n'))
  if (!secao) return []
  return [...secao.matchAll(/^\| (R\d{3}) \|/gm)].map(([, id]) => id)
}

export function bugsNovos(atual, anterior = '') {
  const antigos = new Set(bugsCorrigidos(anterior))
  return bugsCorrigidos(atual).filter((id) => !antigos.has(id))
}

export function ondasNaMain(indice) {
  return [...textoUnix(indice).matchAll(/^\| \[[^\]]+\]\(([^)]+)\) \|[^|\n]+\|[^|\n]+\| na `main` \|$/gm)].map(
    ([, arquivo]) => arquivo,
  )
}

export function problemasResolvidos(textoOnda) {
  const linha = textoUnix(textoOnda).match(/^\s*-\s*\*\*Problemas do rascunho que resolve:\*\*\s*(.+)$/m)?.[1]
  if (!linha) return []
  const ids = new Set()
  for (const [, de, ate] of linha.matchAll(/\bP(\d+)(?:\s+a\s+P(\d+))?\b/g)) {
    for (let n = Number(de); n <= Number(ate ?? de); n++) ids.add(`P${n}`)
  }
  return [...ids]
}

export function problemasAbertos(textoProblemas, resolvidos) {
  const abertos = new Set([...textoUnix(textoProblemas).matchAll(/^\| (P\d+) \|/gm)].map(([, id]) => id))
  return [...new Set(resolvidos)].filter((id) => abertos.has(id))
}

function executar(programa, argumentos) {
  return new Promise((pronto) => {
    execFile(programa, argumentos, { encoding: 'utf8', maxBuffer: LIMITE_SAIDA }, (erro, stdout, stderr) => {
      const saida = `${stdout ?? ''}\n${stderr ?? ''}`.trim()
      if (!erro) return pronto({ ok: true, saida: textoUnix(saida) })
      pronto({ ok: false, saida: ultimasLinhas(saida || erro.message) })
    })
  })
}

// Sem versão ou sem git, estoura: "não achei nada" passaria por "está tudo certo"
const git = (argumentos) =>
  textoUnix(execFileSync('git', ['-c', 'core.quotepath=off', ...argumentos], { encoding: 'utf8', maxBuffer: LIMITE_SAIDA }))

const lerMapa = (caminhos) => Object.fromEntries(caminhos.map((caminho) => [caminho, lerTexto(caminho)]))

function lerArquivosDeTeste() {
  const padroes = PASTAS_TESTES.map((pasta) => `${pasta}/**/*.{rs,ts,tsx,js,jsx,mjs,cjs}`)
  const caminhos = globSync(padroes).filter((arquivo) => {
    const caminho = normalizar(arquivo)
    return !PROPRIOS.has(caminho) && !IGNORAR_PASTA.test(caminho)
  })
  return lerMapa(caminhos)
}

function arquivosDeTesteNaVersao(versao) {
  const padrao = '(#\\[([A-Za-z0-9_]+::)?test\\]|\\b(test|it)\\()'
  const saida = git(['grep', '-l', '-E', padrao, versao, '--', ...PASTAS_TESTES])
  const arquivos = {}
  for (const entrada of saida.trim().split('\n').filter(Boolean)) {
    const caminho = normalizar(entrada.slice(versao.length + 1))
    if (!EXTENSOES_CODIGO.test(caminho) || PROPRIOS.has(caminho) || IGNORAR_PASTA.test(caminho)) continue
    arquivos[caminho] = git(['show', entrada])
  }
  return arquivos
}

const falhaDe = (rotulo, resultado) => (resultado.ok ? '' : `${rotulo}:\n${resultado.saida}`)
const juntarCausas = (partes) => partes.filter(Boolean).join('\n') || undefined
const item = (nome, causa) => (causa ? { nome, r: 'falhou', causa } : { nome, r: 'passou', causa: undefined })

function verificarTestes(versaoAprovada) {
  const atuais = lerArquivosDeTeste()
  const desligados = testesDesligados(atuais)
  const sumidos = versaoAprovada ? testesSumidos(arquivosDeTesteNaVersao(versaoAprovada), atuais) : []
  return juntarCausas([
    desligados.length ? `testes desligados:\n${desligados.join('\n')}` : '',
    sumidos.length ? `testes que sumiram desde ${versaoAprovada}:\n${sumidos.join('\n')}` : '',
  ])
}

async function verificarBugsNovos(versaoAprovada) {
  const atual = lerTexto('docs/regressao.md')
  const anterior = versaoAprovada ? git(['show', `${versaoAprovada}:docs/regressao.md`]) : ''
  const problemas = []
  for (const id of bugsNovos(atual, anterior)) {
    const problema = await provarNoCodigoAntigo(id)
    if (problema) problemas.push(problema)
  }
  return juntarCausas(problemas)
}

function verificarProblemasDoRascunho() {
  const ondas = ondasNaMain(lerTexto('planejamento/00-indice.md'))
  const resolvidos = ondas
    .map((arquivo) => join('planejamento', arquivo))
    .filter((caminho) => existsSync(caminho))
    .flatMap((caminho) => problemasResolvidos(lerTexto(caminho)))
  const abertos = problemasAbertos(lerTexto('docs/problemas-do-rascunho.md'), resolvidos)
  return abertos.length ? `continuam abertos em problemas-do-rascunho.md: ${abertos.join(', ')}` : undefined
}

const rodarNpmAudit = () =>
  process.platform === 'win32'
    ? executar('cmd.exe', ['/c', 'npm', 'audit', '--audit-level=high'])
    : executar('npm', ['audit', '--audit-level=high'])

export async function rodarComandos({ versaoAprovada } = {}) {
  const [clippy, tsc, eslint, cargoAudit, npmAudit] = await Promise.all([
    executar('cargo', ['clippy', '--manifest-path', 'src-tauri/Cargo.toml', '--all-targets', '--all-features', '--', '-D', 'warnings']),
    executar(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit']),
    executar(process.execPath, ['node_modules/eslint/bin/eslint.js', '.', '--max-warnings', '0']),
    executar('cargo', ['audit', '--file', 'src-tauri/Cargo.lock']),
    rodarNpmAudit(),
  ])
  const desligadas = regrasDesligadas(lerMapa(globSync(['src/**/*.{ts,tsx,js,jsx,mjs}', 'src-tauri/src/**/*.rs'])))
  const bugsSemProva = await verificarBugsNovos(versaoAprovada)
  return [
    item('QA7-01 compila sem aviso', juntarCausas([falhaDe('clippy', clippy), falhaDe('tsc', tsc)])),
    item('QA7-08 limites do Clippy e do ESLint', juntarCausas([falhaDe('clippy', clippy), falhaDe('eslint', eslint)])),
    item('QA7-04 nenhum erro ignorado nem regra desligada', juntarCausas([
      falhaDe('clippy', clippy),
      falhaDe('eslint', eslint),
      desligadas.length ? `regras desligadas:\n${desligadas.join('\n')}` : '',
    ])),
    item('QA5-08 dependências sem falha grave', juntarCausas([falhaDe('cargo audit', cargoAudit), falhaDe('npm audit', npmAudit)])),
    item('QA7-02 nenhum teste desligado ou apagado', verificarTestes(versaoAprovada)),
    item('QA7-05 correção testada no código antigo', bugsSemProva),
    item('QA3-12 problemas do rascunho das ondas na main', verificarProblemasDoRascunho()),
  ]
}
