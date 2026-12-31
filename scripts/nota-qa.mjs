// Calcula a nota do QA e compara com a rodada anterior. Quem avalia não faz conta nem decide item que um teste decide.
// Uso: node scripts/nota-qa.mjs artifacts/qa/<data-hora> --alcance   (o que a IA precisa ler nesta feature)
//      node scripts/nota-qa.mjs artifacts/qa/<data-hora> [--final]
//      node scripts/nota-qa.mjs --conferir   (hook: o código atual tem QA aprovado?)
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const MINIMO = 8
const TETO_COM_TRAVA = 5
export const MAX_LINHAS = 400
const CODIGO = ['src', 'src-tauri']

const ler = (arquivo) => readFileSync(arquivo, 'utf8').replaceAll('\r\n', '\n')

// "S2" vale a suíte inteira, e "S1-21 a S1-24" vale o intervalo
function testesCitados(como, suites) {
  const ids = new Set()
  for (const [, s, de, ate] of como.matchAll(/\bS(\d)-(\d{2})(?: a S\d-(\d{2}))?/g))
    for (let n = Number(de); n <= Number(ate ?? de); n++) ids.add(`S${s}-${String(n).padStart(2, '0')}`)
  for (const [, s] of como.matchAll(/\bS(\d)\b(?!-)/g)) for (const id of suites) if (id[1] === s) ids.add(id)
  return [...ids]
}

export const lerSuites = (regressao) => [...regressao.matchAll(/^\| (S\d-\d{2}) \|/gm)].map((m) => m[1])

// Só conta o teste que já foi construído. O conferir.mjs garante que "pronto" tem teste, e "planejado" não
export const testesProntos = (regressao) => new Set([...regressao.matchAll(/^\| (S\d-\d{2}) \|.*\| pronto \|$/gm)].map((m) => m[1]))

export function lerRoteiro(texto, suites) {
  const areas = texto.split(/^## /m).slice(1).flatMap((secao) => {
    const [, n, nome, peso] = secao.match(/^Área (\d) · (.+) \(peso (\d+)\)/) ?? []
    if (!n) return []
    const itens = [...secao.matchAll(/^\| (QA\d-\d{2}) \| (M\d|todos) \| (.+?) \| (.+?) \| (sim|—) \|$/gm)].map(([, id, modulo, oque, como, trava]) => {
      const item = { id, modulo, oque, trava: trava === 'sim', testes: testesCitados(como, suites), olhar: /olhar/.test(como), direto: /passeio|medir|comando/.test(como) }
      for (const t of item.testes) if (!suites.includes(t)) throw new Error(`qa.md: ${id} cita ${t}, que não existe em regressao.md`)
      if (!item.testes.length && !item.olhar && !item.direto) throw new Error(`qa.md: ${id} não diz como provar`)
      return item
    })
    if ((secao.match(/^\| QA/gm)?.length ?? 0) !== itens.length) throw new Error(`qa.md: linha fora do formato na área ${n}`)
    return [{ n, nome, peso: Number(peso), itens }]
  })
  const ids = areas.flatMap((a) => a.itens.map((i) => i.id))
  if (new Set(ids).size !== ids.length) throw new Error('qa.md: id repetido')
  if (areas.reduce((s, a) => s + a.peso, 0) !== 100) throw new Error('qa.md: os pesos não somam 100')
  return areas
}

// Módulo com "Código:" preenchido no fluxograma já começou a ser construído
export const modulosProntos = (fluxograma) =>
  new Set([...fluxograma.matchAll(/^## (M\d)[^\n]*\n+Código: (.+)$/gm)].filter(([, , c]) => c !== '—').map(([, m]) => m))

// Devolve a causa da falha, ou null se passou
function porqueFalhou(item, { feitos, final, testes, olhar, temProva }) {
  const valem = item.testes.filter((t) => final || feitos.has(t))
  for (const t of [...valem, ...(item.direto ? [item.id] : [])]) {
    const r = testes[t]
    if (r?.r !== 'passou') return { causa: `${t} ${r?.r === 'falhou' ? `falhou${r.causa ? `: ${r.causa}` : ''}` : 'não rodou'}`, registro: r?.registro }
  }
  if (item.olhar) {
    const leituras = olhar[item.id] ?? []
    if (leituras.length < 2) return { causa: 'faltam as duas leituras' }
    const ruim = leituras.find((l) => l.r !== 'passou')
    if (ruim) return { causa: leituras.some((l) => l.r === 'passou') ? `as leituras não bateram: ${ruim.causa ?? 'sem causa anotada'}` : (ruim.causa ?? 'sem causa anotada') }
    if (!leituras.every((l) => l.prova && temProva(l.prova))) return { causa: 'passou sem prova guardada' }
  }
  return null
}

export function calcular(areas, { prontos, feitos = new Set(), final = false, testes = {}, olhar = {}, temProva = () => true }) {
  const daLista = new Map(areas.flatMap((a) => a.itens.map((i) => [i.id, i])))
  for (const id of Object.keys(olhar)) if (!daLista.get(id)?.olhar) throw new Error(`olhar.json: ${id} não é item de olhar`)
  const falhas = []
  const passou = []
  const fora = []
  const porArea = areas.map((a) => {
    const valem = a.itens.filter((i) => final || ((i.modulo === 'todos' || prontos.has(i.modulo)) && (!i.testes.length || i.testes.some((t) => feitos.has(t)))))
    fora.push(...a.itens.filter((i) => !valem.includes(i)).map((i) => i.id))
    const antes = passou.length
    for (const i of valem) {
      const f = porqueFalhou(i, { feitos, final, testes, olhar, temProva })
      if (f) falhas.push({ id: i.id, modulo: i.modulo, oque: i.oque, trava: i.trava, ...f })
      else passou.push(i.id)
    }
    return { nome: a.nome, peso: a.peso, valem: valem.length, passaram: passou.length - antes }
  })
  const usadas = porArea.filter((a) => a.valem)
  const bruta = (10 * usadas.reduce((s, a) => s + (a.peso * a.passaram) / a.valem, 0)) / usadas.reduce((s, a) => s + a.peso, 0)
  const travou = falhas.some((f) => f.trava)
  // o 1e-9 tira o erro de decimal, sem arredondar a nota para cima
  const nota = Math.floor(Math.min(bruta, travou ? TETO_COM_TRAVA : 10) * 10 + 1e-9) / 10
  falhas.sort((a, b) => b.trava - a.trava)
  return { nota, aprovado: nota >= MINIMO, travou, porArea, passou, falhas, fora, testesOk: Object.keys(testes).filter((t) => /^S/.test(t) && testes[t].r === 'passou') }
}

// A nota sozinha esconde estrago: com 60 itens, um que quebra tira só uns décimos. Por isso, estragar algo aprovado reprova direto
export function julgar(conta, aprovada, { alvo = [], retirados = [] } = {}) {
  const { quebrou, semMelhora } = comparar(conta, aprovada, alvo)
  const estragou = quebrou.filter((id) => !retirados.includes(id))
  return { ...conta, estragou, naoEntregou: semMelhora, retirados, aprovado: conta.aprovado && !estragou.length && !semMelhora.length }
}

// Compara item por item: a nota pode subir enquanto uma coisa que funcionava quebrou
export function comparar(atual, anterior, alvo = []) {
  const semMelhora = alvo.filter((id) => !atual.passou.includes(id) && !atual.testesOk.includes(id))
  if (!anterior) return { veredito: 'PRIMEIRA RODADA', consertou: [], quebrou: [], semMelhora }
  const falhava = new Set(anterior.falhas.map((f) => f.id))
  const consertou = atual.passou.filter((id) => falhava.has(id))
  // item que passava e saiu da conta também quebrou: ninguém tira um teste para passar
  const agora = new Set([...atual.passou, ...atual.testesOk])
  const quebrou = [...anterior.passou, ...anterior.testesOk].filter((id) => !agora.has(id))
  const veredito = quebrou.length ? (consertou.length ? 'MELHOROU UM LADO E PIOROU OUTRO' : 'PIOROU') : consertou.length ? 'MELHOROU' : 'NÃO MUDOU NADA'
  return { veredito, consertou, quebrou, semMelhora }
}

const n = (x) => x.toFixed(1).replace('.', ',')

export function relatorio(conta, comp, rodada = {}, anterior) {
  const lista = (titulo, ids) => (ids.length ? [`- **${titulo}:** ${ids.join(', ')}`] : [])
  return [
    `# Nota do QA: ${n(conta.nota)} · ${conta.aprovado ? 'APROVADO' : 'REPROVADO'}`,
    '',
    `Versão: ${rodada.versao}. Avaliador: ${rodada.avaliador}. Mínimo para passar: ${n(MINIMO)}.`,
    ...(conta.travou ? ['', `**Uma trava não passou, então a nota não passa de ${TETO_COM_TRAVA}.**`] : []),
    ...(conta.estragou?.length ? ['', `**Reprovado porque estragou o que já estava aprovado: ${conta.estragou.join(', ')}.**`] : []),
    ...(conta.naoEntregou?.length ? ['', `**Reprovado porque não entregou o que devia: ${conta.naoEntregou.join(', ')}.**`] : []),
    ...(conta.retirados?.length ? ['', `Retirado de propósito, com o ok do usuário: ${conta.retirados.join(', ')}.`] : []),
    '',
    `## Comparado com a rodada anterior: ${comp.veredito}`,
    '',
    ...(anterior ? [`- Nota anterior: ${n(anterior.nota)} (${anterior.versao}, ${anterior.avaliador})`] : []),
    ...lista('Passou a funcionar', comp.consertou),
    ...lista('Funcionava e quebrou', comp.quebrou),
    '',
    '| Área | Passaram | Nota da área |',
    '| --- | --- | --- |',
    ...conta.porArea.map((a) => `| ${a.nome} | ${a.passaram} de ${a.valem} | ${a.valem ? n(Math.floor((a.passaram / a.valem) * 100) / 10) : 'fora'} |`),
    ...(conta.fora.length ? ['', `Fora da conta, ainda não construído: ${conta.fora.join(', ')}.`] : []),
    '',
    conta.falhas.length ? '## O que corrigir, nesta ordem' : 'Nada para corrigir.',
    ...conta.falhas.map((f) => `- ${f.trava ? '**TRAVA** ' : ''}${f.id} (${f.modulo}): ${f.oque}. Causa: ${f.causa}.${f.registro ? ` Registro: ${f.registro}` : ''}`),
    ...(conta.aprovado ? [] : ['', 'Pare o que vinha depois, corrija e rode o QA desta feature de novo.']),
    '',
  ].join('\n')
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const semMudanca = (de) => {
  try { git('diff', '--quiet', de, 'HEAD', '--', ...CODIGO); return true } catch { return false }
}
const linhasDe = (...args) => { try { return git(...args).split('\n').filter(Boolean) } catch { return [] } }
const VAZIO = '4b825dc642cb6eb9a060e54bf8d69288fbee4904' // a árvore vazia do git: na primeira feature, tudo é novo

// O programa testa o app inteiro. A IA lê só isto: o que mudou desde o último QA aprovado, quem usa o que mudou e as telas diferentes
// `desde` vale só enquanto não há QA aprovado: é onde acabou o código que já existia antes da primeira nota
export function alcance(pasta, aprovada, pastaAprovada, desde = VAZIO) {
  const de = aprovada?.versao ?? desde
  const arquivos = linhasDe('-c', 'core.quotepath=off', 'diff', '--no-renames', '--numstat', de, 'HEAD', '--', ...CODIGO, ':!*.lock', ':!src-tauri/gen', ':!src-tauri/icons')
    .map((l) => l.split('\t')).map(([mais, menos, nome]) => ({ nome, linhas: (Number(mais) || 0) + (Number(menos) || 0), teste: /\.test\.|\/tests\//.test(nome) }))
  const mudou = new Set(arquivos.map((a) => a.nome))
  const nomes = new Set(arquivos.filter((a) => !a.teste).map((a) => a.nome.match(/\/(m\d_\w+)\//)?.[1] ?? basename(a.nome).replace(/\..*$/, '')).filter((x) => !['mod', 'lib', 'main', 'index'].includes(x)))
  const vizinhos = [...new Set([...nomes].flatMap((x) => linhasDe('grep', '-lwF', x, '--', ...CODIGO).filter((f) => !f.includes(`/${x}/`) && !mudou.has(f))))].sort()
  const fotos = (p) => (p && existsSync(join(p, 'capturas')) ? readdirSync(join(p, 'capturas')).sort() : [])
  const antes = fotos(pastaAprovada)
  const telas = fotos(pasta).filter((f) => !antes.includes(f) || !readFileSync(join(pasta, 'capturas', f)).equals(readFileSync(join(pastaAprovada, 'capturas', f))))
  return { de, arquivos, vizinhos, telas, sumiram: antes.filter((f) => !fotos(pasta).includes(f)), abertas: aprovada?.falhas ?? [], linhas: arquivos.filter((a) => !a.teste).reduce((s, a) => s + a.linhas, 0) }
}

export const notasEm = (pasta) => (!existsSync(pasta) ? [] : readdirSync(pasta).sort().filter((d) => existsSync(join(pasta, d, 'nota.json'))))
const sair = (texto, codigo) => { console.error(texto); process.exit(codigo) }

function principal() {
  const pasta = process.argv.slice(2).find((a) => !a.startsWith('--'))
  const prontos = modulosProntos(ler('docs/fluxograma.md'))
  if (process.argv.includes('--conferir')) {
    if (!prontos.size) return
    const ultima = notasEm('artifacts/qa').at(-1)
    const nota = ultima && JSON.parse(ler(join('artifacts/qa', ultima, 'nota.json')))
    if (!nota) sair('O código não passou pelo QA. Rode a skill qa.', 1)
    if (!semMudanca(nota.versao)) sair('O código mudou depois do último QA. Rode a skill qa.', 1)
    if (!nota.aprovado) sair(`O último QA reprovou, com ${n(nota.nota)}. Corrija e rode de novo.`, 1)
    return
  }
  if (!prontos.size) sair('Ainda não há módulo construído. Não existe nota para dar.', 2)
  if (!pasta) sair('Diga a pasta da rodada: node scripts/nota-qa.mjs artifacts/qa/<data-hora>', 2)
  const json = (nome) => JSON.parse(ler(join(pasta, nome)))
  const mae = dirname(resolve(pasta))
  const antes = notasEm(mae).filter((d) => d < basename(resolve(pasta))).map((d) => [join(mae, d), JSON.parse(ler(join(mae, d, 'nota.json')))])
  const anterior = antes.at(-1)?.[1]
  const [pastaAprovada, aprovada] = antes.findLast(([, x]) => x.aprovado) ?? []
  if (process.argv.includes('--alcance')) {
    const a = alcance(pasta, aprovada, pastaAprovada, json('rodada.json').desde)
    const parte = (titulo, itens) => console.log(`\n${titulo}: ${itens.length || 'nada'}${itens.map((i) => `\n- ${i}`).join('')}`)
    console.log(`Desde ${aprovada ? `o último QA aprovado (${a.de})` : a.de === VAZIO ? 'o começo' : a.de}: ${a.linhas} linhas de código`)
    parte('Ler o que mudou', a.arquivos.map((x) => `${x.nome} (${x.linhas})`))
    parte('Conferir só o trecho que usa o que mudou', a.vizinhos)
    parte('Olhar as telas que ficaram diferentes', a.telas)
    parte('Telas que sumiram', a.sumiram)
    parte('Ficou aberto no último aprovado', a.abertas.map((f) => `${f.id}: ${f.causa}`))
    if (a.linhas > MAX_LINHAS) sair(`\nGrande demais para um QA só: o limite é ${MAX_LINHAS} linhas. Divida a feature.`, 1)
    return
  }
  const rodada = json('rodada.json')
  if (!rodada.versao || !rodada.avaliador) sair('rodada.json precisa de "versao" e "avaliador".', 2)
  const regressao = ler('docs/regressao.md')
  const areas = lerRoteiro(ler('docs/qa.md'), lerSuites(regressao))
  const conta = julgar(calcular(areas, { prontos, feitos: testesProntos(regressao), final: process.argv.includes('--final'), testes: json('testes.json'), olhar: json('olhar.json'), temProva: (p) => existsSync(join(pasta, p)) }), aprovada, rodada)
  const comp = comparar(conta, anterior, rodada.alvo)
  const texto = relatorio(conta, comp, rodada, anterior)
  writeFileSync(join(pasta, 'nota.md'), texto)
  writeFileSync(join(pasta, 'nota.json'), JSON.stringify({ ...rodada, ...conta, ...comp }, null, 1))
  console.log(texto)
  process.exitCode = conta.aprovado ? 0 : 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal()
