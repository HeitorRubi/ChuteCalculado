// Confere se fluxograma, suítes e CLAUDE.md continuam ligados ao código. Uso: node scripts/conferir.mjs
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const IGNORAR = new Set(['node_modules', 'target', 'dist', 'gen'])
const PASTAS_DE_MODULOS = ['src/modulos', 'src-tauri/src']

const juntarCodigo = (pasta) =>
  !existsSync(pasta) ? '' : readdirSync(pasta, { withFileTypes: true }).map((e) => {
    const caminho = join(pasta, e.name)
    if (e.isDirectory()) return IGNORAR.has(e.name) ? '' : juntarCodigo(caminho)
    return /\.(rs|[cm]?[jt]sx?)$/.test(e.name) ? readFileSync(caminho, 'utf8') : ''
  }).join('\n')

const repetidos = (lista) => [...new Set(lista.filter((x, i) => lista.indexOf(x) !== i))]

export function conferir(raiz) {
  const erros = []
  const ler = (arquivo) => readFileSync(join(raiz, arquivo), 'utf8').replaceAll('\r\n', '\n')

  // Fluxograma
  const passos = new Set()
  const prontos = new Set()
  const pastasCitadas = new Set()
  const secoes = new Map(ler('docs/fluxograma.md').split(/^## /m).slice(1).map((s) => [s.slice(0, 2), s]))
  for (let n = 1; n <= 8; n++) {
    const modulo = `M${n}`
    const secao = secoes.get(modulo)
    if (!secao) { erros.push(`fluxograma: falta a seção ${modulo}`); continue }
    const codigo = secao.match(/^Código: (.+)$/m)?.[1]
    const linhaProntos = secao.match(/^Prontos: (.+)$/m)?.[1]
    if (!codigo || !linhaProntos) erros.push(`fluxograma ${modulo}: falta a linha "Código:" ou "Prontos:"`)
    const ids = [...secao.matchAll(/\b(M\d_\d+)(?=[[({])/g)].map((m) => m[1])
    if (!ids.length) erros.push(`fluxograma ${modulo}: diagrama sem passos`)
    for (const id of repetidos(ids)) erros.push(`fluxograma ${modulo}: ${id} definido duas vezes`)
    for (const id of ids) {
      if (!id.startsWith(`${modulo}_`)) erros.push(`fluxograma ${modulo}: ${id} é de outro módulo`)
      passos.add(id)
    }
    for (const [id] of secao.matchAll(/\bM\d_\d+\b/g))
      if (!ids.includes(id)) erros.push(`fluxograma ${modulo}: ${id} é citado, mas não existe no diagrama`)
    for (const [id] of (linhaProntos ?? '').matchAll(/M\d_\d+/g)) prontos.add(id)
    for (const [, pasta] of (codigo ?? '').matchAll(/`([^`]+)`/g)) {
      pastasCitadas.add(pasta.replace(/\/$/, ''))
      if (!existsSync(join(raiz, pasta))) erros.push(`fluxograma ${modulo}: ${pasta} não existe`)
    }
  }
  for (const base of PASTAS_DE_MODULOS) {
    if (!existsSync(join(raiz, base))) continue
    for (const e of readdirSync(join(raiz, base), { withFileTypes: true }))
      if (e.isDirectory() && /^m\d_/.test(e.name) && !pastasCitadas.has(`${base}/${e.name}`))
        erros.push(`fluxograma: a pasta ${base}/${e.name} não está em nenhum "Código:"`)
  }
  const passeio = new Set(juntarCodigo(join(raiz, 'tests/passeio')).match(/\bM\d_\d+\b/g))
  for (const id of prontos) if (!passeio.has(id)) erros.push(`passeio: ${id} está em "Prontos:", mas o passeio não o testa`)
  for (const id of passeio) if (!passos.has(id)) erros.push(`passeio: ${id} não existe no fluxograma`)

  // Suítes
  const linhas = [...ler('docs/regressao.md').matchAll(/^\| (S\d-\d{2}|R\d{3}) \|.*\| ([^|]+) \|$/gm)]
  const naTabela = linhas.map((l) => l[1])
  for (const id of repetidos(naTabela)) erros.push(`regressao.md: ${id} repetido`)
  const nosTestes = new Set()
  const codigo = ['src', 'src-tauri/src', 'src-tauri/tests', 'tests'].map((p) => juntarCodigo(join(raiz, p))).join('\n')
  for (const [, suite, id] of codigo.matchAll(/(?:\bfn\s+|\b(?:it|test)\(\s*['"`])s(\d)[-_](r\d{3}|\d{2})(?!\d)/gi))
    nosTestes.add(/^r/i.test(id) ? id.toUpperCase() : `S${suite}-${id}`)
  for (const [, id, status] of linhas)
    if (status === 'pronto' && !nosTestes.has(id)) erros.push(`regressao.md: ${id} está "pronto", mas nenhum teste tem esse id`)
    else if (status === 'planejado' && nosTestes.has(id)) erros.push(`regressao.md: ${id} já tem teste, troque para "pronto"`)
  for (const id of nosTestes) if (!naTabela.includes(id)) erros.push(`regressao.md: o teste ${id} não está na tabela`)

  const tamanho = ler('CLAUDE.md').trimEnd().split('\n').length
  if (tamanho > 200) erros.push(`CLAUDE.md: ${tamanho} linhas, o máximo é 200`)
  return erros
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const erros = conferir(process.cwd())
  for (const e of erros) console.error(`- ${e}`)
  console.log(erros.length ? `${erros.length} problema(s)` : 'Fluxograma, suítes e CLAUDE.md em dia')
  process.exitCode = erros.length ? 1 : 0
}
