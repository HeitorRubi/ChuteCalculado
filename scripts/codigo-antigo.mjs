// Prova que o teste de um bug corrigido falha no código de antes da correção (QA7-05)
import { execFile } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PRAZO_MS = 5 * 60 * 1000
const LIMITE_SAIDA = 10 * 1024 * 1024
const LIMITE_LINHAS_CAUSA = 20
// Sem `scripts`: os testes de lá trazem bugs de mentira
const PASTAS_BUSCA = ['src', 'src-tauri', 'tests']

const normalizar = (caminho) => caminho.replaceAll('\\', '/')
const textoUnix = (texto) => texto.replaceAll('\r\n', '\n')
const escaparRegex = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const ultimasLinhas = (texto, limite = LIMITE_LINHAS_CAUSA) =>
  textoUnix(texto).trim().split('\n').slice(-limite).join('\n')
const ehTesteRust = (caminho) => /(?:^|\/)tests\/.+\.rs$/.test(caminho)
const ehTesteJs = (caminho) => /\.test\.[^/]+$/.test(caminho)
const pastaTestsRust = (caminho) => caminho.match(/^(.*(?:^|\/)tests)\//)?.[1]

function executar(programa, argumentos, opcoes = {}) {
  return new Promise((pronto) => {
    const config = { encoding: 'utf8', maxBuffer: LIMITE_SAIDA, ...opcoes }
    execFile(programa, argumentos, config, (erro, stdout, stderr) => {
      const saida = textoUnix(`${stdout ?? ''}\n${stderr ?? ''}`.trim())
      pronto({
        ok: !erro,
        codigo: erro?.code ?? 0,
        expirou: Boolean(erro?.killed),
        saida: saida || (erro?.message ?? ''),
      })
    })
  })
}

const git = (argumentos, cwd) =>
  executar('git', ['-c', 'core.quotepath=off', ...argumentos], { cwd })

export function falhouDeVerdade(saida, id) {
  if (!saida || !id) return false
  const texto = textoUnix(saida)
  const alvo = escaparRegex(id)
  const cargo = new RegExp(`^test\\s+\\S*(?<![a-z0-9])${alvo}(?!\\d)\\S*\\s+\\.\\.\\.\\s+FAILED\\s*$`, 'im')
  const tap = new RegExp(`^\\s*not ok \\d+ - [^\\n]*(?<![a-z0-9])${alvo}(?!\\d)`, 'im')
  return cargo.test(texto) || tap.test(texto)
}

async function commitAnterior(id, raiz) {
  const busca = await git(['log', '--format=%H', '--fixed-strings', `--grep=(${id})`, 'HEAD'], raiz)
  if (!busca.ok) return { erro: `${id}: erro ao ler o git log:\n${ultimasLinhas(busca.saida)}` }
  const commits = busca.saida.split('\n').filter(Boolean)
  if (!commits.length) return { erro: `${id}: nenhum commit com (${id}) na mensagem` }
  const correcao = commits.at(-1)
  const pai = await git(['rev-parse', '--verify', `${correcao}^`], raiz)
  if (!pai.ok) return { erro: `${id}: commit ${correcao.slice(0, 7)} não tem commit anterior` }
  return { correcao, pai: pai.saida.trim() }
}

async function arquivosDoBug(id, correcao, raiz) {
  // Só onde o teste é escrito: outros arquivos podem citar o id num texto
  const padrao = `fn +s[0-9]_${id}|^ *(test|it)\\(.S[0-9]-${id}`
  const busca = await git(['grep', '-l', '-i', '-E', padrao, correcao, '--', ...PASTAS_BUSCA], raiz)
  if (!busca.ok) {
    if (busca.codigo === 1) return { erro: `${id}: nenhum arquivo de teste encontrado para ${id}` }
    return { erro: `${id}: erro ao buscar testes de ${id}:\n${ultimasLinhas(busca.saida)}` }
  }
  const caminhos = busca.saida
    .split('\n')
    .filter(Boolean)
    .map((linha) => normalizar(linha.slice(`${correcao}:`.length)))
  const rust = caminhos.filter(ehTesteRust)
  const js = caminhos.filter(ehTesteJs)
  const emProducao = caminhos.filter((caminho) => !ehTesteRust(caminho) && !ehTesteJs(caminho))
  if (emProducao.length) {
    return { erro: `${id}: teste no meio do código de produção não dá para levar: ${emProducao.join(', ')}` }
  }
  // O passeio usa o app montado, que é o de hoje: passaria ou falharia pelo motivo errado
  const doPasseio = js.filter((caminho) => caminho.startsWith('tests/passeio/'))
  if (doPasseio.length) return { erro: `${id}: teste do passeio não roda no código antigo, escreva um menor: ${doPasseio.join(', ')}` }
  if (!rust.length && !js.length) return { erro: `${id}: nenhum arquivo de teste encontrado para ${id}` }
  return { rust, js }
}

async function caminhosParaTrazer(rust, js, correcao, raiz) {
  const caminhos = new Set([...js, ...rust.map(pastaTestsRust).filter(Boolean)])
  const temTestsRaiz = await git(['cat-file', '-e', `${correcao}:tests`], raiz)
  if (temTestsRaiz.ok) caminhos.add('tests')
  return [...caminhos]
}

function removerLigacao(caminho) {
  try {
    lstatSync(caminho)
  } catch {
    return
  }
  try {
    unlinkSync(caminho)
  } catch {
    rmdirSync(caminho)
  }
}

async function prepararWorktree(worktree, dados, raiz, estado) {
  const criar = await git(['worktree', 'add', '--detach', worktree, dados.pai], raiz)
  if (!criar.ok) return `erro ao criar worktree:\n${ultimasLinhas(criar.saida)}`
  estado.criada = true
  const trazer = await git(['-C', worktree, 'checkout', dados.correcao, '--', ...dados.caminhos], raiz)
  if (!trazer.ok) return `erro ao trazer os testes da correção:\n${ultimasLinhas(trazer.saida)}`
  // O Tauri exige dist/index.html mesmo ao rodar só cargo test
  mkdirSync(join(worktree, 'dist'), { recursive: true })
  writeFileSync(join(worktree, 'dist', 'index.html'), '')
  const origem = join(raiz, 'node_modules')
  const destino = join(worktree, 'node_modules')
  if (existsSync(origem) && !existsSync(destino)) {
    symlinkSync(origem, destino, 'junction')
    estado.ligacao = true
  }
  return null
}

function analisarExecucao(id, rotulo, resultado) {
  if (falhouDeVerdade(resultado.saida, id)) return null
  const motivo = resultado.expirou
    ? 'estourou o prazo de 5 minutos'
    : resultado.ok
      ? 'não falhou no código antigo'
      : 'não provou falha do teste no código antigo'
  return `${id}: ${rotulo} ${motivo}\n${ultimasLinhas(resultado.saida)}`
}

async function rodarTestes(id, testes, worktree) {
  const problemas = []
  if (testes.rust.length) {
    const res = await executar('cargo', ['test', '--manifest-path', 'src-tauri/Cargo.toml', id.toLowerCase()], {
      cwd: worktree,
      timeout: PRAZO_MS,
    })
    const falha = analisarExecucao(id, 'cargo test', res)
    if (falha) problemas.push(falha)
  }
  if (testes.js.length) {
    const env = { ...process.env }
    delete env.NODE_TEST_CONTEXT
    const res = await executar(
      process.execPath,
      ['--test', '--test-reporter=tap', `--test-name-pattern=${id.toUpperCase()}`, ...testes.js],
      { cwd: worktree, env, timeout: PRAZO_MS },
    )
    const falha = analisarExecucao(id, 'node --test', res)
    if (falha) problemas.push(falha)
  }
  return problemas.length ? problemas.join('\n') : null
}

async function limparWorktree(pastaTemp, worktree, estado, raiz) {
  // Tira a junction antes de qualquer remoção para nunca apagar o node_modules real
  if (estado.ligacao) removerLigacao(join(worktree, 'node_modules'))
  if (estado.criada) {
    const rem = await git(['worktree', 'remove', '--force', worktree], raiz)
    if (!rem.ok) {
      rmSync(pastaTemp, { recursive: true, force: true })
      await git(['worktree', 'prune'], raiz)
      return
    }
  }
  rmSync(pastaTemp, { recursive: true, force: true })
}

export async function provarNoCodigoAntigo(id, raiz = process.cwd()) {
  const anterior = await commitAnterior(id, raiz)
  if (anterior.erro) return anterior.erro
  const { correcao, pai } = anterior
  // Os testes da própria correção, e não os de hoje: os de hoje podem usar código que nem existia
  const testes = await arquivosDoBug(id, correcao, raiz)
  if (testes.erro) return testes.erro
  const caminhos = await caminhosParaTrazer(testes.rust, testes.js, correcao, raiz)
  const pastaTemp = mkdtempSync(join(tmpdir(), 'codigo-antigo-'))
  const worktree = join(pastaTemp, 'antes')
  const estado = { criada: false, ligacao: false }
  try {
    const erro = await prepararWorktree(worktree, { pai, correcao, caminhos }, raiz, estado)
    if (erro) return `${id}: ${erro}`
    return await rodarTestes(id, testes, worktree)
  } finally {
    await limparWorktree(pastaTemp, worktree, estado, raiz)
  }
}
