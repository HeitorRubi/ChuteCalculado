// Uso: npm run regressao
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

// Nome que não é texto fixo não dá para conferir, então também é problema
function comandosDaTela([arquivo, codigo]) {
  const nomes = []
  const visitar = (no) => {
    if (ts.isCallExpression(no) && /(^|\.)invoke$/.test(no.expression.getText())) {
      const [nome] = no.arguments
      nomes.push(nome && ts.isStringLiteralLike(nome) ? nome.text : `invoke com nome que não é texto fixo: ${no.getText()}`)
    }
    ts.forEachChild(no, visitar)
  }
  visitar(ts.createSourceFile(arquivo, codigo, ts.ScriptTarget.Latest, true))
  return nomes
}

const comandosDoRust = (codigo) =>
  [...codigo.replace(/\/\/.*/g, '').matchAll(/generate_handler!\s*\[([^\]]*)\]/g)].flatMap(([, lista]) => lista.split(',').map((nome) => nome.trim().split('::').at(-1)).filter(Boolean))

// `telas` é { arquivo: codigo }: a extensão muda como o TypeScript lê `<T>`
function comandosQueFaltam(telas, codigoRust) {
  const existem = new Set(comandosDoRust(codigoRust))
  return Object.entries(telas).flatMap(comandosDaTela).filter((nome) => !existem.has(nome))
}

const lerTudo = (padrao) => Object.fromEntries(globSync(padrao).filter((nome) => !nome.includes('.test.')).map((nome) => [nome, readFileSync(nome, 'utf8')]))

test('S0-02 todo comando chamado pela tela existe no Rust', () => {
  assert.deepEqual(comandosQueFaltam(lerTudo('src/**/*.{ts,tsx}'), Object.values(lerTudo('src-tauri/src/**/*.rs')).join('\n')), [])
})

test('S0-02 comando que falta no Rust é acusado', () => {
  const tela = "invoke('abrir_ciclo'); invoke<Resposta>('fantasma', { id: 1 }); core.invoke('comentado'); invoke('')"
  assert.deepEqual(comandosQueFaltam({ 'tela.tsx': tela }, '// generate_handler![comentado]\ngenerate_handler![m2_ciclo::abrir_ciclo,]'), ['fantasma', 'comentado', ''])
})

test('S0-02 comando que existe no Rust passa, com qualquer aspas e tipo', () => {
  const tela = "invoke('um'); invoke(\"dois\"); invoke<Record<string, Array<number>>>(`tres`)"
  assert.deepEqual(comandosQueFaltam({ 'tela.tsx': tela }, 'generate_handler![\n  um,\n  m1::dois, // comentário\n  crate::m2::tres,\n]'), [])
})

test('S0-02 nome que não é texto fixo é acusado', () => {
  assert.equal(comandosQueFaltam({ 'util.ts': "const f = <T>(x: T) => x; invoke(nome); invoke(`a_${b}`); invoke('a' + b)" }, '').length, 3)
})
