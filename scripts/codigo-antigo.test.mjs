// Uso: node --test scripts/codigo-antigo.test.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { falhouDeVerdade, provarNoCodigoAntigo } from './codigo-antigo.mjs'

function cenario(t) {
  const raiz = mkdtempSync(join(tmpdir(), 'codigo-antigo-teste-'))
  t.after(() => rmSync(raiz, { recursive: true, force: true }))
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', '-c', 'core.hooksPath=nenhum', ...args], {
      cwd: raiz,
      encoding: 'utf8',
    }).trim()
  const grava = (arq, txt) => {
    mkdirSync(join(raiz, arq, '..'), { recursive: true })
    writeFileSync(join(raiz, arq), txt)
  }
  const commit = (mensagem) => {
    git('add', '-A')
    git('commit', '-qm', mensagem)
  }
  git('init', '-q')
  grava('.gitignore', 'node_modules/\n')
  grava('node_modules/sentinela.txt', 'intacto')
  return { raiz, git, grava, commit }
}

test('falhouDeVerdade reconhece cargo que falhou e rejeita passou ou erro de compilação', () => {
  const falhou = [
    'running 1 test',
    'test m2_ciclo::tests::s2_r001_parcial_some ... FAILED',
    '',
    'test result: FAILED. 0 passed; 1 failed; 0 ignored',
  ].join('\n')
  const passou = [
    'running 1 test',
    'test m2_ciclo::tests::s2_r001_parcial_some ... ok',
    '',
    'test result: ok. 1 passed; 0 failed; 0 ignored',
  ].join('\n')
  const naoCompilou = [
    'error[E0425]: cannot find function `somar` in this scope',
    ' --> src-tauri/src/m2_ciclo/tests/parcial.rs:4:5',
    'error: could not compile `chutecalculado`',
  ].join('\n')
  assert.equal(falhouDeVerdade(falhou, 'R001'), true)
  assert.equal(falhouDeVerdade(passou, 'R001'), false)
  assert.equal(falhouDeVerdade(naoCompilou, 'R001'), false)
})

test('falhouDeVerdade reconhece TAP que falhou e rejeita passou ou teste ausente', () => {
  const falhou = [
    'TAP version 13',
    '# Subtest: S0-R001 soma dois números',
    'not ok 1 - S0-R001 soma dois números',
    '1..1',
  ].join('\n')
  const passou = [
    'TAP version 13',
    '# Subtest: S0-R001 soma dois números',
    'ok 1 - S0-R001 soma dois números',
    '1..1',
  ].join('\n')
  const semTeste = [
    'TAP version 13',
    '1..0',
    '# tests 0',
    '# pass 0',
    '# fail 0',
  ].join('\n')
  assert.equal(falhouDeVerdade(falhou, 'R001'), true)
  assert.equal(falhouDeVerdade(passou, 'R001'), false)
  assert.equal(falhouDeVerdade(semTeste, 'R001'), false)
})

test('provarNoCodigoAntigo aceita quando o teste falha antes da correção e limpa a worktree', async (t) => {
  const { raiz, git, grava, commit } = cenario(t)
  grava('src/soma.mjs', 'export const somar = (a, b) => a - b\n')
  commit('feat(s0): soma inicial')
  grava('src/soma.mjs', 'export const somar = (a, b) => a + b\n')
  grava(
    'tests/soma.test.mjs',
    [
      "import assert from 'node:assert/strict'",
      "import { test } from 'node:test'",
      "import { somar } from '../src/soma.mjs'",
      "test('S0-R001 soma dois números', () => { assert.equal(somar(2, 3), 5) })",
    ].join('\n') + '\n',
  )
  commit('fix(s0): corrige soma (R001)')

  const resultado = await provarNoCodigoAntigo('R001', raiz)
  assert.equal(resultado, null)
  assert.equal(git('worktree', 'list').split('\n').filter(Boolean).length, 1)
  assert.equal(readFileSync(join(raiz, 'node_modules/sentinela.txt'), 'utf8'), 'intacto')
})

test('provarNoCodigoAntigo devolve problema quando o teste também passa no código antigo', async (t) => {
  const { raiz, git, grava, commit } = cenario(t)
  grava('src/soma.mjs', 'export const somar = (a, b) => a + b\n')
  commit('feat(s0): soma já certa')
  grava(
    'tests/soma.test.mjs',
    [
      "import assert from 'node:assert/strict'",
      "import { test } from 'node:test'",
      "import { somar } from '../src/soma.mjs'",
      "test('S0-R001 soma dois números', () => { assert.equal(somar(2, 3), 5) })",
    ].join('\n') + '\n',
  )
  commit('fix(s0): adiciona teste sem mudar código (R001)')

  const resultado = await provarNoCodigoAntigo('R001', raiz)
  assert.equal(typeof resultado, 'string')
  assert.match(resultado, /R001/)
  assert.match(resultado, /não falhou/)
  assert.equal(git('worktree', 'list').split('\n').filter(Boolean).length, 1)
  assert.equal(readFileSync(join(raiz, 'node_modules/sentinela.txt'), 'utf8'), 'intacto')
})
