// O que vale para toda tela. Uso: npm run passeio
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as esperar } from 'node:timers/promises'
import { abrirApp, clicarEEsperarAviso, conexoesParaFora, lerBanco, lerRegistro, mudarRelogio, noPrazo, novaPastaDeDados } from './app.mjs'

// Todo botão, link e campo do app, com o que o clique deixa no registro. Apareceu um novo: ponha aqui e escreva o teste do que ele
// faz. "Desfazer" pede o teste de que volta ao que era, e "Apagar" o de que pergunta antes
const CONTROLES = { 'Salvar relatório': { m: 'M8', passo: 'M8_14', acao: 'salvar_relatorio', ok: true } }

const ACHAR_CONTROLES = "[...document.querySelectorAll('button, a, input, select, textarea, [role=button], [tabindex]')]"
const VER_CONTROLES = `return ${ACHAR_CONTROLES}.map((c) => (c.ariaLabel || c.labels?.[0]?.innerText || c.innerText || '').trim())`

test('QA1-33 QA2-05 QA2-06 toda tela só tem os controles que o passeio já testa', async (t) => {
  const app = await abrirApp(novaPastaDeDados(t))
  assert.deepEqual(await app.navegador.executeScript(VER_CONTROLES, []), Object.keys(CONTROLES))
  await app.fechar()
})

test('QA1-33 S0-20 M8_13 abrir o app e clicar em cada controle da tela deixam uma linha cada no registro', async (t) => {
  const dados = novaPastaDeDados(t)
  mudarRelogio(dados, '2027-01-10T14:03:22.120Z')
  const app = await abrirApp(dados)
  const [{ ms: tempo, ...abertura }] = lerRegistro(dados)
  assert.deepEqual(abertura, { h: '2027-01-10T14:03:22.120Z', m: 'M8', passo: 'M8_1', acao: 'abrir_dados', ok: true })
  assert.ok(Number.isInteger(tempo))
  const nomes = await app.navegador.executeScript(VER_CONTROLES, [])
  for (const [i, nome] of nomes.entries()) {
    const antes = lerRegistro(dados).length
    await app.navegador.executeScript(`${ACHAR_CONTROLES}[${i}].click()`, [])
    await noPrazo((async () => { while (lerRegistro(dados).length === antes) await esperar(20) })(), `o clique em "${nome}" aparecer no registro`)
    const { h, ms, ...linha } = lerRegistro(dados).at(-1)
    assert.deepEqual(linha, CONTROLES[nome])
    assert.ok(!Number.isNaN(Date.parse(h)) && Number.isInteger(ms), 'falta a hora ou o tempo')
  }
  await app.fechar()
})

test('M8_14 S0-11 o relatório sai num arquivo que dá para ler, sem o nome nem a pasta da pessoa', async (t) => {
  const dados = novaPastaDeDados(t)
  mudarRelogio(dados, '2027-01-10T14:03:22.120Z')
  const app = await abrirApp(dados)
  const aviso = await clicarEEsperarAviso(app)
  await app.fotografar('relatorio-salvo')
  await app.fechar()
  const [nome] = readdirSync(join(dados, 'relatorios'))
  assert.ok(aviso.includes(nome) && aviso.includes('Nada foi enviado'), aviso)
  const texto = readFileSync(join(dados, 'relatorios', nome), 'utf8')
  assert.match(texto, /M8_1 {2}abrir_dados {2}certo/)
  for (const proibido of [userInfo().username, dados, tmpdir()]) assert.ok(!texto.includes(proibido), `${proibido} está no relatório`)
})

test('QA3-05 todo controle tem nome, e toda imagem diz o que é ou que é enfeite', async (t) => {
  const app = await abrirApp(novaPastaDeDados(t))
  const semNome = (await app.navegador.executeScript(VER_CONTROLES, [])).filter((nome) => !nome)
  assert.equal(semNome.length, 0)
  assert.deepEqual(await app.navegador.executeScript("return [...document.querySelectorAll('img:not([alt])')].map((i) => i.src)", []), [])
  await app.fechar()
})

// Ainda não há hora nem placar para somar. Tabela nova: ponha aqui e simule a semana de uso com ela
test('QA2-07 o banco só tem as tabelas que o passeio já soma', async (t) => {
  const dados = novaPastaDeDados(t)
  await (await abrirApp(dados)).fechar()
  assert.deepEqual(lerBanco(dados, "SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name"), [{ name: 'aparelhos' }, { name: 'neste_aparelho' }])
})

test('QA5-04 o app não fala com nada fora do PC', async (t) => {
  const app = await abrirApp(novaPastaDeDados(t))
  assert.deepEqual(await conexoesParaFora(app.pid), [])
  await app.fechar()
})
