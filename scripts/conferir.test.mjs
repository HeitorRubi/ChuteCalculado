// Uso: node --test scripts/conferir.test.mjs
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { conferir } from './conferir.mjs'

function projeto(t) {
  const raiz = mkdtempSync(join(tmpdir(), 'conferir-'))
  t.after(() => rmSync(raiz, { recursive: true }))
  const diagrama = (n) => `## M${n} · X\n\nCódigo: —\nProntos: —\n\n  M${n}_1[a] --> M${n}_2{b}\n`
  const escrever = (arquivo, texto) => {
    mkdirSync(dirname(join(raiz, arquivo)), { recursive: true })
    writeFileSync(join(raiz, arquivo), texto)
  }
  const trocar = (arquivo, de, para) => escrever(arquivo, readFileSync(join(raiz, arquivo), 'utf8').replace(de, para))
  escrever('docs/fluxograma.md', [1, 2, 3, 4, 5, 6, 7, 8].map(diagrama).join('\n'))
  escrever('docs/regressao.md', '| S2-01 | algo | planejado |\n')
  escrever('CLAUDE.md', 'x\n')
  return { raiz, escrever, trocar }
}

test('o repositório atual está em dia', () => assert.deepEqual(conferir(process.cwd()), []))

test('projeto coerente passa', (t) => {
  const { raiz, escrever, trocar } = projeto(t)
  trocar('docs/fluxograma.md', 'Código: —\nProntos: —', 'Código: `src-tauri/src/m1_x`\nProntos: M1_1')
  escrever('src-tauri/src/m1_x/mod.rs', '#[test]\nfn s2_01_algo() {}\nfn s2_r001_bug() {}')
  escrever('tests/passeio/a.ts', "passo('M1_1')")
  escrever('docs/regressao.md', '| S2-01 | algo | pronto |\n| R001 | hoje | a | b | pronto |\n')
  assert.deepEqual(conferir(raiz), [])
})

const casos = {
  'passo pronto sem passeio': [(p) => p.trocar('docs/fluxograma.md', 'Prontos: —', 'Prontos: M1_1'), /M1_1.*passeio não o testa/],
  'passeio cita passo removido': [(p) => p.escrever('tests/passeio/a.ts', "passo('M1_9')"), /M1_9 não existe/],
  'pasta de módulo fora do fluxograma': [(p) => p.escrever('src/modulos/m2_ciclo/a.tsx', ''), /m2_ciclo não está/],
  'pasta citada que sumiu': [(p) => p.trocar('docs/fluxograma.md', 'Código: —', 'Código: `src/x`'), /src\/x não existe/],
  'módulo apagado': [(p) => p.trocar('docs/fluxograma.md', '## M4', '## Z4'), /falta a seção M4/],
  'seta para passo inexistente': [(p) => p.trocar('docs/fluxograma.md', 'M1_2{b}', 'M1_2{b} --> M1_7'), /M1_7 é citado/],
  'pronto sem teste': [(p) => p.trocar('docs/regressao.md', 'planejado', 'pronto'), /S2-01 está "pronto"/],
  'teste pulado não conta': [(p) => { p.trocar('docs/regressao.md', 'planejado', 'pronto'); p.escrever('src/a.test.tsx', "it.skip('S2-01 x')") }, /S2-01 está "pronto"/],
  'teste fora da tabela': [(p) => p.escrever('src/a.test.tsx', "it('S3-04 x')"), /S3-04 não está na tabela/],
  'teste feito e ainda planejado': [(p) => p.escrever('src/a.test.tsx', "it('S2-01 x')"), /S2-01 já tem teste/],
  'CLAUDE.md grande demais': [(p) => p.escrever('CLAUDE.md', 'x\n'.repeat(201)), /201 linhas/],
}
for (const [nome, [estragar, esperado]] of Object.entries(casos))
  test(nome, (t) => {
    const p = projeto(t)
    assert.deepEqual(conferir(p.raiz), [])
    estragar(p)
    assert.match(conferir(p.raiz).join('\n'), esperado)
  })
