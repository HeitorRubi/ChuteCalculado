// Roda a regressão e o passeio e grava o testes.json que o QA lê (formato na skill qa).
// Uso: node scripts/testar.mjs [regressao|passeio] [--pasta artifacts/qa/<data-hora>]
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { run } from 'node:test'
import { fileURLToPath } from 'node:url'

const TESTES_DE_CODIGO = ['scripts/*.test.mjs', 'tests/*.test.mjs', 'tests/cli-falso/*.test.mjs']
const TESTES_DO_PASSEIO = ['tests/passeio/*.test.mjs']
const MANIFESTO = ['--manifest-path', 'src-tauri/Cargo.toml']

// O id vem no nome do teste: "S2-01 ..." no JavaScript e "s2_01_..." no Rust. Falha sem id também aparece, pelo nome
export function idsDe(nome) {
  const ids = [...nome.matchAll(/(?<![a-z0-9])S(\d)[-_](R\d{3}|\d{2})(?!\d)/gi)].map(([, suite, id]) => `S${suite}-${id.toUpperCase()}`)
  return [...ids, ...(nome.match(/\bQA\d-\d{2}\b/g) ?? [])]
}

// O mesmo id pode ter vários testes: um que falha derruba o id
export function juntar(resultados, antes = {}) {
  const juntos = { ...antes }
  for (const { nome, r, causa } of resultados) {
    const ids = idsDe(nome)
    if (!ids.length && r === 'falhou') ids.push(nome)
    if (r === 'pulou') continue
    for (const id of ids) if (juntos[id]?.r !== 'falhou') juntos[id] = r === 'falhou' ? { r, causa } : { r }
  }
  return juntos
}

export function lerCargo(saida, codigo) {
  const causas = new Map([...saida.matchAll(/^---- (\S+) stdout ----\n([\s\S]*?)(?=\n---- |\n\nfailures:|\nnote: |(?![\s\S]))/gm)].map(([, nome, texto]) => [nome, texto.trim()]))
  const testes = [...saida.matchAll(/^test (\S+) \.\.\. (ok|FAILED|ignored)/gm)].map(([, nome, fim]) => (fim !== 'FAILED' ? { nome, r: fim === 'ok' ? 'passou' : 'pulou' } : { nome, r: 'falhou', causa: causas.get(nome) ?? 'sem causa na saída' }))
  if (codigo !== 0 && !testes.some((t) => t.r === 'falhou')) testes.push({ nome: 'cargo test', r: 'falhou', causa: saida.trim().split('\n').slice(-20).join('\n') })
  return testes
}

export async function rodarNode(arquivos, { juntos = true } = {}) {
  if (!arquivos.length) return [{ nome: 'procurar os testes', r: 'falhou', causa: 'nenhum arquivo de teste encontrado' }]
  const resultados = []
  // só o teste em si: o arquivo e o grupo também mandam evento quando falham, sem a causa
  const anotar = (r) => ({ name, skip, todo, details }) => {
    if (r === 'passou' && details.type === 'suite') return
    const pulou = skip !== undefined || todo !== undefined
    resultados.push({ nome: name, r: pulou ? 'pulou' : r, causa: r === 'falhou' ? (details.error.cause?.message ?? details.error.message) : undefined })
  }
  const fluxo = run({ files: arquivos, concurrency: juntos })
  fluxo.on('test:pass', anotar('passou')).on('test:fail', anotar('falhou'))
  for await (const _ of fluxo);
  return resultados
}

function rodarPrograma(programa, argumentos) {
  return new Promise((pronto, falhou) => {
    const processo = spawn(programa, argumentos)
    let saida = ''
    for (const canal of [processo.stdout, processo.stderr]) canal.on('data', (parte) => { saida += parte })
    processo.on('error', falhou).on('close', (codigo) => pronto({ codigo, saida: saida.replaceAll('\r\n', '\n') }))
  })
}

async function testarRust() {
  const { codigo, saida } = await rodarPrograma('cargo', ['test', ...MANIFESTO])
  return lerCargo(saida, codigo)
}

async function montarApp() {
  const { codigo, saida } = await rodarPrograma(process.execPath, ['node_modules/@tauri-apps/cli/tauri.js', 'build', '--debug', '--no-bundle', '--features', 'passeio'])
  if (codigo !== 0) return [{ nome: 'montar o app do passeio', r: 'falhou', causa: saida.trim().split('\n').slice(-20).join('\n') }]
  const { target_directory: pasta } = JSON.parse(execFileSync('cargo', ['metadata', '--no-deps', '--format-version', '1', ...MANIFESTO], { encoding: 'utf8' }))
  process.env.CHUTE_APP = join(pasta, 'debug', process.platform === 'win32' ? 'chutecalculado.exe' : 'chutecalculado')
  return []
}

function pastaDaRodada(argumentos) {
  const pedida = argumentos[argumentos.indexOf('--pasta') + 1]
  if (argumentos.includes('--pasta') && !pedida) throw new Error('Diga a pasta depois de --pasta')
  const agora = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().replace('T', '-').replaceAll(':', '').slice(0, 17)
  return resolve(argumentos.includes('--pasta') ? pedida : join('artifacts/passeio', agora))
}

async function principal(argumentos) {
  const so = argumentos.find((a) => a === 'regressao' || a === 'passeio')
  const pasta = pastaDaRodada(argumentos)
  mkdirSync(pasta, { recursive: true })
  process.env.PATH = `${join(homedir(), '.cargo', 'bin')}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH}`
  process.env.CHUTE_CAPTURAS = join(pasta, 'capturas')
  // O passeio vem depois, sozinho: ele mede tempo, e os outros testes ocupam o processador
  const partes = await Promise.all([...(so === 'passeio' ? [] : [testarRust(), rodarNode(globSync(TESTES_DE_CODIGO))]), ...(so === 'regressao' ? [] : [montarApp()])])
  if (so !== 'regressao' && process.env.CHUTE_APP) partes.push(await rodarNode(globSync(TESTES_DO_PASSEIO), { juntos: false }))
  const resultados = partes.flat()
  const arquivo = join(pasta, 'testes.json')
  writeFileSync(arquivo, JSON.stringify(juntar(resultados, existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, 'utf8')) : {}), null, 1))
  const com = (r) => resultados.filter((t) => t.r === r)
  const [falhas, pulados] = [com('falhou'), com('pulou')]
  console.log(`${com('passou').length} passaram, ${falhas.length} falharam, ${pulados.length} pulados. ${arquivo}`)
  for (const { nome } of pulados) console.log(`- pulado: ${nome}`)
  for (const { nome, causa } of falhas) console.log(`\n- ${nome}\n  ${causa.replaceAll('\n', '\n  ')}`)
  process.exitCode = falhas.length ? 1 : 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await principal(process.argv.slice(2))
