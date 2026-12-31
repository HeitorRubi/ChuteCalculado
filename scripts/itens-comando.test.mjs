// Uso: npm run regressao
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  bugsNovos,
  nomesDeTestes,
  ondasNaMain,
  problemasAbertos,
  problemasResolvidos,
  regrasDesligadas,
  testesDesligados,
  testesSumidos,
} from './itens-comando.mjs'

test('aceita código sem regra desligada', () => {
  const arquivos = {
    'src/app.tsx': 'export function App() { return <main>ok</main> }\n',
    'src-tauri/src/lib.rs': 'pub fn somar(a: i32, b: i32) -> i32 { a + b }\n',
  }
  assert.deepEqual(regrasDesligadas(arquivos), [])
})

test('acusa regras desligadas no Rust e no TypeScript', () => {
  const arquivos = {
    'src-tauri\\src\\m2_ciclo\\mod.rs': [
      '#[allow(clippy::unwrap_used)]',
      'fn a() {}',
      '#[allow(unused, clippy::expect_used)]',
      'fn b() {}',
      '#[allow(clippy::too_many_lines)]',
      'fn c() {}',
    ].join('\n'),
    'src\\tela.tsx': [
      '// eslint-disable-next-line max-params',
      'const x = 1',
      '// @ts-ignore',
      'const y = 2',
      '// @ts-expect-error',
      'const z = 3',
      '// @ts-nocheck',
    ].join('\n'),
  }
  const achados = regrasDesligadas(arquivos)
  assert.equal(achados.length, 7)
  assert.match(achados[0], /^src-tauri\/src\/m2_ciclo\/mod\.rs:1:/)
  assert.match(achados[3], /^src\/tela\.tsx:1: eslint-disable/)
})

test('aceita testes ativos e ignora texto de exemplo em escrita de arquivo', () => {
  const arquivos = {
    'src-tauri/src/lib.rs': '#[test]\nfn s0_01_passa() {}\n',
    'tests/exemplo.test.mjs': [
      "test('S0-01 passa', () => {})",
      "test('só no Windows', { skip: process.platform !== 'win32' }, () => {})",
      "writeFileSync(arquivo, \"test.skip('S0-03 pulado', () => {})\")",
    ].join('\n'),
  }
  assert.deepEqual(testesDesligados(arquivos), [])
})

test('acusa testes desligados em Rust e JavaScript', () => {
  const arquivos = {
    'src-tauri/src/lib.rs': '#[test]\n#[ignore = "depois"]\nfn s1_01_pulado() {}\n',
    'tests/exemplo.test.mjs': [
      "test.skip('a', () => {})",
      "test.todo('b')",
      "test.only('c', () => {})",
      "it.skip('d', () => {})",
      "describe.skip('e', () => {})",
      "test('f', { skip: true }, () => {})",
      "test('g', { todo: 'motivo' }, () => {})",
    ].join('\n'),
  }
  assert.equal(testesDesligados(arquivos).length, 8)
})

test('acusa nome de teste que sumiu desde a versão aprovada', () => {
  const antes = {
    'src-tauri/src/m2.rs': '#[test]\nfn s2_01_parcial() {}\n#[test]\n#[should_panic]\nfn s2_02_erro() {}\n',
    'tests/app.test.mjs': "test('S0-01 pasta', () => {})\nit(\"S0-02 comandos\", () => {})\n",
  }
  const agora = {
    'src-tauri/src/m2.rs': '#[test]\nfn s2_01_parcial() {}\n',
    'tests/app.test.mjs': "test('S0-01 pasta', () => {})\n",
  }
  assert.deepEqual(nomesDeTestes(antes['src-tauri/src/m2.rs']), ['s2_01_parcial', 's2_02_erro'])
  assert.deepEqual(testesSumidos(antes, antes), [])
  assert.deepEqual(testesSumidos(antes, agora), ['s2_02_erro', 'S0-02 comandos'])
})

test('aponta só os bugs novos da tabela Bugs corrigidos', () => {
  const anterior = [
    '## Bugs corrigidos',
    '| Id | Data | Sintoma | Causa raiz | Status |',
    '| --- | --- | --- | --- | --- |',
    '| R001 | 2026-12-30 | x | y | pronto |',
    '## Verificação à mão',
    '| R009 | manual | testar |',
  ].join('\n')
  const atual = [
    '## Bugs corrigidos',
    '| Id | Data | Sintoma | Causa raiz | Status |',
    '| --- | --- | --- | --- | --- |',
    '| R001 | 2026-12-30 | x | y | pronto |',
    '| R002 | 2026-12-31 | z | w | pronto |',
    '## Verificação à mão',
    '| R010 | manual | testar |',
  ].join('\n')
  assert.deepEqual(bugsNovos(anterior, anterior), [])
  assert.deepEqual(bugsNovos(atual, anterior), ['R002'])
  assert.deepEqual(bugsNovos(atual), ['R001', 'R002'])
})

test('confere problemas das ondas na main, inclusive intervalos', () => {
  const indice = [
    '| Onda | No fim dela dá para | Depende de | Estado |',
    '| --- | --- | --- | --- |',
    '| [04 · Cores](04-aparencia-e-menu.md) | tema | 03 | na `main` |',
    '| [05 · Risco](05-testes-de-risco.md) | testar | 01 | a fazer |',
  ].join('\n')
  const onda = '- **Problemas do rascunho que resolve:** P8 a P10, P14\n'
  const resolvidos = problemasResolvidos(onda)
  const tabelaFechada = '| P1 | M3 | outro |\n| P11 | M6 | outro |\n'
  const tabelaAberta = '| P1 | M3 | outro |\n| P9 | todos | foco |\n| P14 | todos | letra |\n'
  assert.deepEqual(ondasNaMain(indice), ['04-aparencia-e-menu.md'])
  assert.deepEqual(resolvidos, ['P8', 'P9', 'P10', 'P14'])
  assert.deepEqual(problemasAbertos(tabelaFechada, resolvidos), [])
  assert.deepEqual(problemasAbertos(tabelaAberta, resolvidos), ['P9', 'P14'])
})
