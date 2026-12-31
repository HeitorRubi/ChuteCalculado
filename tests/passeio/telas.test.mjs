// O que vale para toda tela. Uso: npm run passeio
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { abrirApp, clicarEEsperarAviso, conexoesParaFora, esperarAte, irPara, lerBanco, lerRegistro, mudarRelogio, novaPastaDeDados } from './app.mjs'

// Todo botão, link e campo do app, com o que o clique deixa no registro. Apareceu um novo: ponha aqui e escreva o teste do que ele
// faz. "Desfazer" pede o teste de que volta ao que era, e "Apagar" o de que pergunta antes
const APARENCIA = { m: 'M8', passo: 'M8_15', acao: 'guardar_aparencia', ok: true, tela: 'configuracoes' }
const DICAS = { m: 'M8', passo: 'M8_16', acao: 'guardar_dicas_vistas', ok: true, tela: 'configuracoes' }
const abrirTela = (tela) => ({ m: 'M8', passo: 'M8_13', acao: 'abrir_tela', ok: true, tela })
const MENU = { Início: abrirTela('inicio'), Configurações: abrirTela('configuracoes') }
const CONTROLES = {
  Início: MENU,
  Configurações: {
    ...MENU,
    // A dica de primeira vez some com o clique, e volta com "Ver as dicas de novo"
    Entendi: DICAS,
    Grafite: APARENCIA, 'Azul da capa': APARENCIA, Clara: APARENCIA,
    Claro: APARENCIA, Escuro: APARENCIA, Automático: APARENCIA,
    Normal: APARENCIA, Grande: APARENCIA, 'Muito grande': APARENCIA,
    'Ver as dicas de novo': DICAS,
    'Salvar relatório': { m: 'M8', passo: 'M8_14', acao: 'salvar_relatorio', ok: true, tela: 'configuracoes' },
  },
}

const ACHAR_CONTROLES = "[...document.querySelectorAll('button, a, input, select, textarea, [role=button], [tabindex]:not([tabindex=\"-1\"])')]"
const VER_CONTROLES = `return ${ACHAR_CONTROLES}.map((c) => (c.ariaLabel || c.labels?.[0]?.innerText || c.innerText || '').trim())`

test('QA1-33 QA2-05 QA2-06 toda tela só tem os controles que o passeio já testa', async (t) => {
  const app = await abrirApp(novaPastaDeDados(t))
  for (const [tela, controles] of Object.entries(CONTROLES)) {
    await irPara(app, tela)
    assert.deepEqual(await app.navegador.executeScript(VER_CONTROLES, []), Object.keys(controles), tela)
  }
  await app.fechar()
})

test('QA1-33 S0-20 M8_13 abrir o app e clicar em cada controle da tela deixam uma linha cada no registro', async (t) => {
  const dados = novaPastaDeDados(t)
  mudarRelogio(dados, '2027-01-10T14:03:22.120Z')
  const app = await abrirApp(dados)
  const { ms: tempo, ...abertura } = lerRegistro(dados).find((linha) => linha.acao === 'abrir_dados')
  assert.deepEqual(abertura, { h: '2027-01-10T14:03:22.120Z', m: 'M8', passo: 'M8_1', acao: 'abrir_dados', ok: true })
  assert.ok(Number.isInteger(tempo))
  for (const [tela, controles] of Object.entries(CONTROLES)) {
    for (const [nome, esperada] of Object.entries(controles)) {
      await irPara(app, tela)
      const antes = lerRegistro(dados).length
      await app.navegador.executeScript(`const nomes = (() => { ${VER_CONTROLES} })(); ${ACHAR_CONTROLES}[nomes.indexOf(arguments[0])].click()`, [nome])
      await esperarAte(() => lerRegistro(dados).length > antes, `o clique em "${nome}" aparecer no registro`)
      const { h, ms, ...linha } = lerRegistro(dados).at(-1)
      assert.deepEqual(linha, esperada)
      assert.ok(!Number.isNaN(Date.parse(h)) && Number.isInteger(ms), 'falta a hora ou o tempo')
    }
  }
  await app.fechar()
})

test('M8_14 S0-11 o relatório sai num arquivo que dá para ler, sem o nome nem a pasta da pessoa', async (t) => {
  const dados = novaPastaDeDados(t)
  mudarRelogio(dados, '2027-01-10T14:03:22.120Z')
  const app = await abrirApp(dados)
  await irPara(app, 'Configurações')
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
  for (const tela of Object.keys(CONTROLES)) {
    await irPara(app, tela)
    const semNome = (await app.navegador.executeScript(VER_CONTROLES, [])).filter((nome) => !nome)
    assert.equal(semNome.length, 0, tela)
    assert.deepEqual(await app.navegador.executeScript("return [...document.querySelectorAll('img:not([alt])')].map((i) => i.src)", []), [], tela)
  }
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
