// Uso: npm run regressao
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { idsDe, juntar, lerCargo, lerRegistros, rodarNode } from './testar.mjs'

test('acha os ids no nome do teste, no Rust e no JavaScript', () => {
  assert.deepEqual(idsDe('m2_ciclo::tests::s2_01_parcial_continua'), ['S2-01'])
  assert.deepEqual(idsDe('s2_r001_parcial_some_ao_pausar'), ['S2-R001'])
  assert.deepEqual(idsDe('QA6-01 e S0-01 abre rápido'), ['S0-01', 'QA6-01'])
  assert.deepEqual(idsDe('testes2_01 não é id'), [])
})

test('um teste que falha derruba o id, em qualquer ordem', () => {
  const [certo, errado] = [{ nome: 'S0-01 a', r: 'passou' }, { nome: 'S0-01 b', r: 'falhou', causa: 'x' }]
  const esperado = { 'S0-01': { r: 'falhou', causa: 'x' } }
  assert.deepEqual(juntar([certo, errado]), esperado)
  assert.deepEqual(juntar([errado, certo]), esperado)
  assert.deepEqual(juntar([certo], juntar([errado])), esperado)
})

test('lê a causa da falha do Rust, e teste ignorado não conta', () => {
  const saida = 'test a::s1_01_x ... ok\ntest a::s1_02_y ... FAILED\ntest a::s1_03_z ... ignored\n\nfailures:\n\n---- a::s1_02_y stdout ----\npanicked at lib.rs:3:\nesquerda 1, direita 2\n\nfailures:\n    a::s1_02_y\n'
  assert.deepEqual(juntar(lerCargo(saida, 101)), { 'S1-01': { r: 'passou' }, 'S1-02': { r: 'falhou', causa: 'panicked at lib.rs:3:\nesquerda 1, direita 2' } })
})

test('não achar nenhum teste é falha', async () => {
  assert.equal((await rodarNode([]))[0].r, 'falhou')
})

test('Rust que não compila vira falha, com o fim da saída', () => {
  assert.deepEqual(juntar(lerCargo('error[E0425]: nome não existe', 101)), { 'cargo test': { r: 'falhou', causa: 'error[E0425]: nome não existe' } })
})

test('falha provocada num teste de verdade sai com a causa, e o pulado não conta', (t) => {
  const pasta = mkdtempSync(join(tmpdir(), 'testar-'))
  t.after(() => rmSync(pasta, { recursive: true }))
  const arquivo = join(pasta, 'exemplo.test.mjs')
  writeFileSync(arquivo, "import { test } from 'node:test'\ntest('S0-01 quebra', () => { throw new Error('de propósito') })\ntest('S0-02 passa', () => {})\ntest.skip('S0-03 pulado', () => {})\ntest('quebra sem id', () => { throw new Error('outra') })\n")
  const roda = join(pasta, 'roda.mjs')
  writeFileSync(roda, `import { juntar, rodarNode } from '${new URL('testar.mjs', import.meta.url)}'\nconsole.log(JSON.stringify(juntar(await rodarNode([process.argv[2]]))))\n`)
  // sem isto, o Node acha que já está dentro de um teste e não roda o de dentro
  const { NODE_TEST_CONTEXT: _, ...env } = process.env
  const saida = execFileSync(process.execPath, [roda, arquivo], { encoding: 'utf8', env })
  assert.deepEqual(JSON.parse(saida), { 'S0-01': { r: 'falhou', causa: 'de propósito' }, 'S0-02': { r: 'passou' }, 'quebra sem id': { r: 'falhou', causa: 'outra' } })
})

test('a versão publicada não leva o plugin que controla o app de fora', () => {
  const arvore = (...extra) => execFileSync('cargo', ['tree', '--offline', '--prefix', 'none', '--manifest-path', 'src-tauri/Cargo.toml', ...extra], { encoding: 'utf8' })
  assert.doesNotMatch(arvore(), /wdio/)
  assert.match(arvore('--features', 'passeio'), /tauri-plugin-wdio-webdriver/)
})

test('a falha do passeio leva o registro dela, e erro que ninguém tratou derruba o QA6-05', () => {
  const falha = [{ nome: 'S2-01 pausa', r: 'falhou', causa: 'x' }]
  const linha = (naoTratados) => `${JSON.stringify({ teste: 'S2-01 pausa', pasta: 'registros/a', naoTratados })}\n`
  assert.deepEqual(juntar(lerRegistros(falha, linha([]))), { 'S2-01': { r: 'falhou', causa: 'x', registro: 'registros/a' }, 'QA6-05': { r: 'passou' } })
  const duas = lerRegistros(falha, linha([]) + linha([]).replace('registros/a', 'registros/b'))
  assert.equal(duas[0].registro, 'registros/b', 'vale a pasta em que o teste parou')
  assert.match(juntar(lerRegistros([], linha([{ acao: 'pausar', erro: 'banco' }])))['QA6-05'].causa, /registros\/a: pausar banco/)
  assert.equal(juntar(lerRegistros([], ''))['QA6-05'].r, 'falhou')
})
