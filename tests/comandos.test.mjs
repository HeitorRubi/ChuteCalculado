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

// Comando que não começa pelo registro ficaria de fora dele, e ninguém perceberia
function comandosForaDoRegistro(codigoRust) {
  const comandos = [...codigoRust.replace(/\/\/.*/g, '').matchAll(/#\[tauri::command[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)[\s\S]*?\{\s*([\s\S]*?)\|\|/g)]
  const certo = (nome, comeco) => comeco.match(/^registro\s*\.acao\(\s*"(M\d_\d+)",\s*"(\w+)",\s*$/)?.[2] === nome
  const contados = codigoRust.replace(/\/\/.*/g, '').match(/#\[tauri::command/g)?.length ?? 0
  return [...comandos.filter(([, nome, comeco]) => !certo(nome, comeco)).map(([, nome]) => nome), ...(contados === comandos.length ? [] : ['comando que não deu para ler'])]
}

test('S0-20 todo comando do Rust passa pelo registro, com o nome dele', () => {
  assert.deepEqual(comandosForaDoRegistro(Object.values(lerTudo('src-tauri/src/**/*.rs')).join('\n')), [])
})

test('S0-20 comando fora do registro, ou anotado com outro nome, é acusado', () => {
  const comando = (nome, corpo) => `#[tauri::command(async)]\npub fn ${nome}(registro: State<Registro>) -> Result<(), Erro> {\n    ${corpo}\n}\n`
  const certo = comando('certo', 'registro.acao("M2_1", "certo", || Ok(()))')
  assert.deepEqual(comandosForaDoRegistro(certo), [])
  assert.deepEqual(comandosForaDoRegistro(certo + comando('trocado', 'registro.acao("M2_1", "certo", || Ok(()))')), ['trocado'])
  assert.deepEqual(comandosForaDoRegistro(comando('solto', 'let x = || 1; Ok(())')), ['solto'])
  assert.deepEqual(comandosForaDoRegistro(comando('mudo', 'Ok(())')), ['comando que não deu para ler'])
})
