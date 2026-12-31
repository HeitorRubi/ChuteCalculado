// Uso: node --test scripts/medidores.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PASTA_CLIPPY_CONF = join(RAIZ, 'src-tauri')
const LINHAS_PERMITIDAS_FUNCAO = 40
const LINHAS_PERMITIDAS_COMPONENTE = 100

const eslint = new ESLint({ cwd: RAIZ })

async function mensagensEslint(codigo, arquivo) {
  const [resultado] = await eslint.lintText(codigo, { filePath: join(RAIZ, arquivo) })
  return resultado.messages
}

function gerarFuncaoTs(totalLinhas) {
  const linhasCorpo = totalLinhas - 4
  const passos = Array.from({ length: linhasCorpo }, () => '  total += 1')
  return ['export function somar(): number {', '  let total = 0', ...passos, '  return total', '}'].join('\n')
}

function gerarComponenteTsx(totalLinhas) {
  const linhasCorpo = totalLinhas - 4
  const passos = Array.from({ length: linhasCorpo }, () => '  total += 1')
  return ['export function Cartao() {', '  let total = 0', ...passos, '  return <div>{total}</div>', '}'].join('\n')
}

function localizarCargo() {
  const noPath = spawnSync('cargo', ['--version'], { encoding: 'utf8' })
  if (noPath.status === 0) return 'cargo'
  const caminhoPadrao = join(homedir(), '.cargo', 'bin', 'cargo.exe')
  if (existsSync(caminhoPadrao)) return caminhoPadrao
  return null
}

function lerSecaoLintsClippy() {
  const cargoToml = readFileSync(join(RAIZ, 'src-tauri', 'Cargo.toml'), 'utf8')
  const trecho = cargoToml.match(/\[lints\.clippy\][\s\S]*?(?=\r?\n\[|$)/)
  assert.ok(trecho, 'seção [lints.clippy] não encontrada em src-tauri/Cargo.toml')
  return trecho[0].trim()
}

function gerarFuncaoRust(nome, linhasCorpo, parametros) {
  const assinatura = parametros.map((p) => `${p}: i32`).join(', ')
  const soma = parametros.join(' + ')
  const passos = Array.from({ length: linhasCorpo - 2 }, () => '    total += 1;')
  return [`pub fn ${nome}(${assinatura}) -> i32 {`, `    let mut total = ${soma};`, ...passos, '    total', '}'].join('\n')
}

function rodarClippyEmProjeto(t, codigoLibRs) {
  const cargo = localizarCargo()
  assert.ok(cargo, 'cargo não encontrado no PATH nem em ~/.cargo/bin/cargo.exe')

  const pasta = mkdtempSync(join(tmpdir(), 'medidores-clippy-'))
  t.after(() => rmSync(pasta, { recursive: true, force: true }))

  mkdirSync(join(pasta, 'src'), { recursive: true })
  const cargoToml = [
    '[package]',
    'name = "medidor_teste"',
    'version = "0.1.0"',
    'edition = "2024"',
    '',
    lerSecaoLintsClippy(),
    '',
  ].join('\n')

  writeFileSync(join(pasta, 'Cargo.toml'), cargoToml)
  writeFileSync(join(pasta, 'src', 'lib.rs'), codigoLibRs)

  return spawnSync(cargo, ['clippy', '--offline', '--', '-D', 'warnings'], {
    cwd: pasta,
    encoding: 'utf8',
    env: {
      ...process.env,
      CLIPPY_CONF_DIR: PASTA_CLIPPY_CONF,
      CARGO_TARGET_DIR: join(pasta, 'target'),
    },
  })
}

test('ESLint barra função de 41 linhas em .ts', async () => {
  const erros = await mensagensEslint(gerarFuncaoTs(LINHAS_PERMITIDAS_FUNCAO + 1), 'src/exemplo.ts')
  assert.ok(erros.some((m) => m.ruleId === 'max-lines-per-function'))
})

test('ESLint aceita função de 40 linhas em .ts', async () => {
  const erros = await mensagensEslint(gerarFuncaoTs(LINHAS_PERMITIDAS_FUNCAO), 'src/exemplo.ts')
  assert.deepEqual(erros, [])
})

test('ESLint barra componente de 101 linhas em .tsx', async () => {
  const erros = await mensagensEslint(gerarComponenteTsx(LINHAS_PERMITIDAS_COMPONENTE + 1), 'src/Cartao.tsx')
  assert.ok(erros.some((m) => m.ruleId === 'max-lines-per-function'))
})

test('ESLint aceita componente de 100 linhas em .tsx', async () => {
  const erros = await mensagensEslint(gerarComponenteTsx(LINHAS_PERMITIDAS_COMPONENTE), 'src/Cartao.tsx')
  assert.deepEqual(erros, [])
})

test('ESLint barra função de 41 linhas que não é componente em .tsx', async () => {
  const erros = await mensagensEslint(gerarFuncaoTs(LINHAS_PERMITIDAS_FUNCAO + 1), 'src/Cartao.tsx')
  assert.deepEqual(erros.map((m) => m.ruleId), ['chute/linhas-fora-de-componente'])
})

test('ESLint aceita componente de 100 linhas escrito como seta', async () => {
  const codigo = gerarComponenteTsx(LINHAS_PERMITIDAS_COMPONENTE).replace('function Cartao()', 'const Cartao = () =>')
  assert.deepEqual(await mensagensEslint(codigo, 'src/Cartao.tsx'), [])
})

test('ESLint barra função com 5 parâmetros', async () => {
  const codigo = 'export function calcular(a: number, b: number, c: number, d: number, e: number) { return a + b + c + d + e }\n'
  const erros = await mensagensEslint(codigo, 'src/exemplo.ts')
  assert.ok(erros.some((m) => m.ruleId === 'max-params'))
})

test('ESLint aceita função com 4 parâmetros', async () => {
  const codigo = 'export function calcular(a: number, b: number, c: number, d: number) { return a + b + c + d }\n'
  const erros = await mensagensEslint(codigo, 'src/exemplo.ts')
  assert.deepEqual(erros, [])
})

test('ESLint barra catch vazio', async () => {
  const codigo = 'export function tentar(acao: () => void) { try { acao() } catch {} }\n'
  const erros = await mensagensEslint(codigo, 'src/exemplo.ts')
  assert.ok(erros.some((m) => m.ruleId === 'no-restricted-syntax'))
})

test('ESLint barra catch só com comentário', async () => {
  const codigo = 'export function tentar(acao: () => void) { try { acao() } catch { /* ignorar */ } }\n'
  const erros = await mensagensEslint(codigo, 'src/exemplo.ts')
  assert.ok(erros.some((m) => m.ruleId === 'no-restricted-syntax'))
})

test('ESLint barra .catch(() => {})', async () => {
  const codigo = 'export function iniciar(promessa: Promise<void>) { return promessa.catch(() => {}) }\n'
  const erros = await mensagensEslint(codigo, 'src/exemplo.ts')
  assert.ok(erros.some((m) => m.ruleId === 'no-restricted-syntax'))
})

test('ESLint barra .catch(function () {})', async () => {
  const codigo = 'export function iniciar(promessa: Promise<void>) { return promessa.catch(function () {}) }\n'
  const erros = await mensagensEslint(codigo, 'src/exemplo.ts')
  assert.ok(erros.some((m) => m.ruleId === 'no-restricted-syntax'))
})

test('ESLint barra .catch que devolve null ou undefined', async () => {
  for (const valor of ['null', 'undefined']) {
    const codigo = `export function iniciar(promessa: Promise<void>) { return promessa.catch(() => ${valor}) }\n`
    const erros = await mensagensEslint(codigo, 'src/exemplo.ts')
    assert.ok(erros.some((m) => m.ruleId === 'no-restricted-syntax'), valor)
  }
})

test('ESLint aceita catch que trata o erro', async () => {
  const codigo = 'export function tentar(acao: () => void, lidar: (erro: unknown) => void) { try { acao() } catch (erro) { lidar(erro) } }\n'
  const erros = await mensagensEslint(codigo, 'src/exemplo.ts')
  assert.deepEqual(erros, [])
})

test('ESLint aceita catch vazio em arquivo de teste', async () => {
  const codigo = 'export function tentar(acao: () => void) { try { acao() } catch {} }\n'
  const erros = await mensagensEslint(codigo, 'src/x.test.ts')
  assert.deepEqual(erros, [])
})

test('Clippy barra 41 linhas, 5 parâmetros, unwrap e expect', (t) => {
  const codigo = [
    gerarFuncaoRust('grande_demais', LINHAS_PERMITIDAS_FUNCAO + 1, ['a']),
    'pub fn muitos_parametros(a: i32, b: i32, c: i32, d: i32, e: i32) -> i32 { a + b + c + d + e }',
    'pub fn usa_unwrap(valor: Option<i32>) -> i32 { valor.unwrap() }',
    'pub fn usa_expect(valor: Option<i32>) -> i32 { valor.expect("sem valor") }',
  ].join('\n\n')

  const resultado = rodarClippyEmProjeto(t, codigo)
  const saida = `${resultado.stdout}\n${resultado.stderr}`

  assert.notEqual(resultado.status, 0, `esperava falha do clippy, saída:\n${saida}`)
  assert.match(saida, /index\.html#too_many_lines/)
  assert.match(saida, /index\.html#too_many_arguments/)
  assert.match(saida, /index\.html#unwrap_used/)
  assert.match(saida, /index\.html#expect_used/)
})

test('Clippy aceita função de 40 linhas com 4 parâmetros', (t) => {
  const codigo = gerarFuncaoRust('no_limite', LINHAS_PERMITIDAS_FUNCAO, ['a', 'b', 'c', 'd'])
  const resultado = rodarClippyEmProjeto(t, codigo)
  const saida = `${resultado.stdout}\n${resultado.stderr}`

  assert.equal(resultado.status, 0, `esperava sucesso do clippy, saída:\n${saida}`)
})
