// Uso: node --test scripts/nota-qa.test.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { calcular, comparar, lerRoteiro, lerSuites, modulosProntos, relatorio, testesProntos } from './nota-qa.mjs'

const ler = (a) => readFileSync(a, 'utf8').replaceAll('\r\n', '\n')
const suites = ['S0-01', 'S2-01', 'S2-02', 'S2-03', 'S8-01']
const item = (id, modulo = 'todos', trava = '—', como = 'passeio') => `| ${id} | ${modulo} | faz algo | ${como} | ${trava} |`
const roteiro = (a, b) => lerRoteiro(`## Área 1 · Um (peso 60)\n\n${a.join('\n')}\n\n## Área 2 · Dois (peso 40)\n\n${b.join('\n')}\n`, suites)
const uma = (...itens) => lerRoteiro(`## Área 1 · Um (peso 100)\n\n${itens.join('\n')}\n`, suites)
const seq = (n) => Array.from({ length: n }, (_, i) => `QA1-${String(i + 1).padStart(2, '0')}`)
const ok = (ids) => Object.fromEntries(ids.map((id) => [id, { r: 'passou' }]))
const areas = roteiro(seq(10).map((id) => item(id)), [item('QA2-01', 'M8', 'sim'), item('QA2-02')])
const prontos = new Set(['M2', 'M8'])
const conta = (a, ids, resto) => calcular(a, { prontos, feitos: new Set(suites), testes: ok(ids), ...resto })

test('o qa.md do repositório é válido, e todo teste citado existe', () => {
  assert.equal(lerRoteiro(ler('docs/qa.md'), lerSuites(ler('docs/regressao.md'))).length, 7)
})

test('tudo certo dá 10', () => {
  const r = conta(areas, [...seq(10), 'QA2-01', 'QA2-02'])
  assert.deepEqual([r.nota, r.aprovado, r.falhas.length], [10, true, 0])
})

test('8 cravado passa, e um pouco menos não é arredondado para cima', () => {
  const nota = (total, certos) => { const r = conta(uma(...seq(total).map((id) => item(id))), seq(certos)); return [r.nota, r.aprovado] }
  assert.deepEqual(nota(10, 8), [8, true])
  assert.deepEqual(nota(99, 79), [7.9, false])
})

test('trava que falha ou não roda segura a nota em 5', () => {
  const r = conta(areas, [...seq(10), 'QA2-02'])
  assert.deepEqual([r.nota, r.travou, r.falhas[0].id, r.falhas[0].causa], [5, true, 'QA2-01', 'QA2-01 não rodou'])
})

test('teste decide sozinho: um id do intervalo ou da suíte que falha derruba o item', () => {
  const faixa = uma(item('QA1-01', 'M2', '—', 'S2-01 a S2-03'))
  assert.equal(conta(faixa, ['S2-01', 'S2-02', 'S2-03']).nota, 10)
  assert.equal(conta(faixa, ['S2-01', 'S2-03']).falhas[0].causa, 'S2-02 não rodou')
  const suite = uma(item('QA1-01', 'M2', '—', 'S2, passeio'))
  assert.equal(conta(suite, ['S2-01', 'S2-02', 'S2-03']).falhas[0].causa, 'QA1-01 não rodou')
  assert.throws(() => calcular(faixa, { prontos, olhar: { 'QA1-01': [] } }), /não é item de olhar/)
})

test('olhar precisa de duas leituras iguais e com prova', () => {
  const a = uma(item('QA1-01', 'todos', '—', 'olhar'))
  const sim = { r: 'passou', prova: 'a.png' }
  const causa = (l, temProva) => calcular(a, { prontos, olhar: { 'QA1-01': l }, temProva }).falhas[0]?.causa
  assert.equal(causa([sim, sim]), undefined)
  assert.equal(causa([sim]), 'faltam as duas leituras')
  assert.match(causa([sim, { r: 'falhou', causa: 'botão cortado' }]), /não bateram: botão cortado/)
  assert.equal(causa([sim, sim], () => false), 'passou sem prova guardada')
})

test('módulo não construído fica fora, menos na nota final', () => {
  const a = uma(item('QA1-01', 'todos', '—', 'S0-01, S8-01'), item('QA1-02', 'M8'))
  const so2 = { prontos: new Set(['M2']), feitos: new Set(['S0-01']), testes: ok(['S0-01']) }
  assert.equal(calcular(a, so2).nota, 10)
  assert.equal(calcular(a, { ...so2, final: true }).nota, 0)
  assert.deepEqual([...modulosProntos('## M1 · A\n\nCódigo: —\n\n## M2 · B\n\nCódigo: `src/m2`\n')], ['M2'])
})

test('teste planejado não derruba a nota, o pronto derruba, e a final conta tudo', () => {
  assert.deepEqual([...testesProntos('| S2-01 | a | pronto |\n| S2-02 | b | planejado |\n')], ['S2-01'])
  const a = uma(item('QA1-01', 'M2', 'sim', 'S2-01 a S2-03'), item('QA1-02', 'todos', 'sim', 'S8-01'))
  const so1 = { feitos: new Set(['S2-01']) }
  const r = conta(a, ['S2-01'], so1)
  assert.deepEqual([r.nota, r.travou, r.fora], [10, false, ['QA1-02']])
  assert.equal(conta(a, [], so1).nota, 0)
  assert.equal(conta(a, ['S2-01'], { ...so1, final: true }).nota, 0)
  assert.match(relatorio(r, comparar(r)), /ainda não construído: QA1-02/)
  assert.deepEqual(comparar(r, conta(a, suites)).quebrou, ['QA1-02', 'S0-01', 'S2-02', 'S2-03', 'S8-01'], 'sair da conta depois de passar é quebrar')
})

test('compara com a rodada anterior, item por item', () => {
  const r = (...ids) => conta(uma(...seq(3).map((id) => item(id))), ids)
  const v = (antes, agora, alvo) => comparar(r(...agora), antes && r(...antes), alvo)
  assert.equal(v(null, ['QA1-01']).veredito, 'PRIMEIRA RODADA')
  assert.equal(v(['QA1-01'], ['QA1-01', 'QA1-02']).veredito, 'MELHOROU')
  assert.deepEqual(v(['QA1-01'], []).quebrou, ['QA1-01'])
  assert.equal(v(['QA1-01'], ['QA1-02', 'QA1-03']).veredito, 'MELHOROU UM LADO E PIOROU OUTRO')
  const nada = v(['QA1-01'], ['QA1-01'], ['QA1-02'])
  assert.deepEqual([nada.veredito, nada.semMelhora], ['NÃO MUDOU NADA', ['QA1-02']])
})

test('roteiro torto é recusado', () => {
  assert.throws(() => uma(item('QA1-01'), item('QA1-01')), /repetido/)
  assert.throws(() => lerRoteiro('## Área 1 · Um (peso 60)\n', suites), /100/)
  assert.throws(() => uma('| QA1-01 | M1 | faltou coluna | sim |'), /formato/)
  assert.throws(() => uma(item('QA1-01', 'todos', '—', 'S2-99')), /não existe/)
  assert.throws(() => uma(item('QA1-01', 'todos', '—', 'confie')), /como provar/)
})

test('o relatório traz a trava primeiro, a causa e o registro', () => {
  const c = calcular(areas, { prontos, testes: { ...ok(seq(10)), 'QA2-02': { r: 'falhou', causa: 'botão sem efeito', registro: 'a.jsonl:12' } } })
  const t = relatorio(c, comparar(c), { versao: 'abc', avaliador: 'Opus alto' })
  assert.match(t, /Nota do QA: 5,0 · REPROVADO/)
  assert.ok(t.indexOf('QA2-01') < t.indexOf('QA2-02'))
  assert.match(t, /botão sem efeito\. Registro: a\.jsonl:12/)
})

test('o hook barra código sem QA, mudado depois do QA ou reprovado', (t) => {
  const raiz = mkdtempSync(join(tmpdir(), 'qa-'))
  t.after(() => rmSync(raiz, { recursive: true }))
  const git = (...a) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', '-c', 'core.hooksPath=nenhum', ...a], { cwd: raiz, encoding: 'utf8' }).trim()
  const grava = (arq, txt) => { mkdirSync(join(raiz, arq, '..'), { recursive: true }); writeFileSync(join(raiz, arq), txt) }
  const commit = () => { git('add', '-A'); git('commit', '-qm', 'x'); return git('rev-parse', 'HEAD') }
  const confere = () => spawnSync(process.execPath, ['scripts/nota-qa.mjs', '--conferir'], { cwd: raiz, encoding: 'utf8' })
  cpSync('scripts/nota-qa.mjs', join(raiz, 'scripts/nota-qa.mjs'))
  git('init', '-q')
  grava('.gitignore', 'artifacts/\n')
  grava('docs/fluxograma.md', '## M2 · B\n\nCódigo: —\n')
  commit()
  assert.equal(confere().status, 0, 'sem código, não cobra')
  grava('docs/fluxograma.md', '## M2 · B\n\nCódigo: `src/m2`\n')
  grava('src/m2/a.ts', '1')
  const versao = commit()
  assert.match(confere().stderr, /não passou pelo QA/)
  const nota = (aprovado) => grava('artifacts/qa/2027-01-10/nota.json', JSON.stringify({ versao, nota: aprovado ? 9 : 7, aprovado }))
  nota(false)
  assert.match(confere().stderr, /reprovou/)
  nota(true)
  assert.equal(confere().status, 0)
  grava('docs/x.md', 'só documento')
  commit()
  assert.equal(confere().status, 0, 'documento não pede QA novo')
  grava('src/m2/a.ts', '2')
  commit()
  assert.match(confere().stderr, /mudou depois/)
})

// Repositório de mentira, para rodar o script como na vida real
function cenario(t) {
  const raiz = mkdtempSync(join(tmpdir(), 'qa-'))
  t.after(() => rmSync(raiz, { recursive: true }))
  const git = (...a) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', '-c', 'core.hooksPath=nenhum', ...a], { cwd: raiz, encoding: 'utf8' }).trim()
  const grava = (arq, txt) => { mkdirSync(join(raiz, arq, '..'), { recursive: true }); writeFileSync(join(raiz, arq), txt) }
  const commit = () => { git('add', '-A'); git('commit', '-qm', 'x'); return git('rev-parse', 'HEAD') }
  const roda = (...a) => { const r = spawnSync(process.execPath, ['scripts/nota-qa.mjs', ...a], { cwd: raiz, encoding: 'utf8' }); return { status: r.status, texto: r.stdout + r.stderr } }
  cpSync('scripts/nota-qa.mjs', join(raiz, 'scripts/nota-qa.mjs'))
  git('init', '-q')
  grava('.gitignore', 'artifacts/\n')
  grava('docs/fluxograma.md', '## M2 · Ciclo\n\nCódigo: `src-tauri/src/m2_ciclo`\n\n## M3 · Assuntos\n\nCódigo: `src-tauri/src/m3_assuntos`\n')
  const itens = Array.from({ length: 19 }, (_, i) => item(`QA1-${String(i + 3).padStart(2, '0')}`))
  grava('docs/qa.md', `## Área 1 · Um (peso 100)\n\n${[item('QA1-01', 'M2', '—', 'S2-01'), item('QA1-02', 'M3', '—', 'S3-01'), ...itens].join('\n')}\n`)
  const feature = (dia, arquivos, prontas, testes, extra) => {
    for (const [a, x] of Object.entries(arquivos)) grava(a, x)
    grava('docs/regressao.md', ['S2-01', 'S3-01'].map((id) => `| ${id} | algo | ${prontas.includes(id) ? 'pronto' : 'planejado'} |`).join('\n') + '\n')
    const pasta = `artifacts/qa/${dia}`
    grava(`${pasta}/rodada.json`, JSON.stringify({ versao: commit(), avaliador: 'x', ...extra }))
    grava(`${pasta}/olhar.json`, '{}')
    grava(`${pasta}/testes.json`, JSON.stringify({ ...ok(itens.map((i) => i.slice(2, 8))), ...testes }))
    return pasta
  }
  return { raiz, grava, roda, feature }
}
const ciclo = 'src-tauri/src/m2_ciclo/mod.rs'
const assuntos = 'src-tauri/src/m3_assuntos/mod.rs'

test('feature nova que quebra a antiga reprova na hora, mesmo com nota acima de 8', (t) => {
  const { roda, feature } = cenario(t)
  assert.equal(roda(feature('d1', { [ciclo]: 'pub fn horas() {}\n' }, ['S2-01'], ok(['S2-01']), { alvo: ['QA1-01'] })).status, 0)

  const quebrou = { ...ok(['S3-01']), 'S2-01': { r: 'falhou', causa: 'horas erradas' } }
  const r = roda(feature('d2', { [assuntos]: 'use crate::m2_ciclo::horas;\n' }, ['S2-01', 'S3-01'], quebrou, { alvo: ['QA1-02'] }))
  assert.match(r.texto, /Nota do QA: 9,5 · REPROVADO/)
  assert.match(r.texto, /estragou o que já estava aprovado: QA1-01, S2-01/)

  // Continua quebrado: compara com o último aprovado, e não com a rodada que já estava ruim
  assert.equal(roda(feature('d3', { [assuntos]: '// outra tentativa\n' }, ['S2-01', 'S3-01'], quebrou)).status, 1)
  assert.equal(roda(feature('d4', { [assuntos]: '// certo\n' }, ['S2-01', 'S3-01'], ok(['S2-01', 'S3-01']))).status, 0)
  assert.match(roda(feature('d5', { [assuntos]: '// sem o teste\n' }, ['S3-01'], ok(['S3-01']))).texto, /estragou.*S2-01/, 'tirar o teste não resolve')
  assert.equal(roda(feature('d6', { [assuntos]: '// combinado\n' }, ['S3-01'], ok(['S3-01']), { retirados: ['QA1-01', 'S2-01'] })).status, 0)
})

test('feature que não entrega o que prometeu reprova', (t) => {
  const { roda, feature } = cenario(t)
  const r = roda(feature('d1', { [ciclo]: '// nada\n' }, [], {}, { alvo: ['S2-01'] }))
  assert.equal(r.status, 1)
  assert.match(r.texto, /não entregou o que devia: S2-01/)
})

test('o alcance traz só o que mudou, quem usa e as telas diferentes, e barra feature grande', (t) => {
  const { grava, roda, feature } = cenario(t)
  const dois = ok(['S2-01', 'S3-01'])
  const d1 = feature('d1', { [ciclo]: 'pub fn horas() {}\n', [assuntos]: 'use crate::m2_ciclo::horas;\n', 'src/ui/Botao.tsx': '1\n' }, ['S2-01', 'S3-01'], dois)
  grava(`${d1}/capturas/ciclo.png`, 'a')
  grava(`${d1}/capturas/assuntos.png`, 'b')
  assert.match(roda(d1, '--alcance').texto, /Desde o começo: 3 linhas/)
  roda(d1)
  const d2 = feature('d2', { [ciclo]: 'pub fn horas() { 1; }\n' }, ['S2-01', 'S3-01'], dois)
  grava(`${d2}/capturas/ciclo.png`, 'mudou')
  grava(`${d2}/capturas/assuntos.png`, 'b')
  const a = roda(d2, '--alcance')
  assert.equal(a.status, 0)
  assert.match(a.texto, /Ler o que mudou: 1\n- src-tauri\/src\/m2_ciclo\/mod\.rs \(2\)/)
  assert.match(a.texto, /usa o que mudou: 1\n- src-tauri\/src\/m3_assuntos\/mod\.rs/)
  assert.match(a.texto, /telas que ficaram diferentes: 1\n- ciclo\.png/)
  assert.doesNotMatch(a.texto, /Botao/)
  const grande = roda(feature('d3', { [ciclo]: '// linha\n'.repeat(401) }, ['S2-01', 'S3-01'], dois), '--alcance')
  assert.equal(grande.status, 1)
  assert.match(grande.texto, /Divida a feature/)
})

test('na primeira nota, `desde` tira da leitura o que já existia, e depois de um aprovado não vale mais', (t) => {
  const { raiz, roda, feature } = cenario(t)
  const testes = ok(['S2-01'])
  const antes = JSON.parse(readFileSync(join(raiz, feature('d1', { [ciclo]: '// linha\n'.repeat(401) }, ['S2-01'], testes), 'rodada.json'))).versao
  assert.match(roda(feature('d2', { [assuntos]: '// novo\n' }, ['S2-01'], testes, { desde: antes }), '--alcance').texto, /: 1 linhas/)
  roda('artifacts/qa/d2')
  assert.match(roda(feature('d3', { [assuntos]: '// novo\n// mais\n' }, ['S2-01'], testes, { desde: antes }), '--alcance').texto, /último QA aprovado .*: 1 linhas/)
})
