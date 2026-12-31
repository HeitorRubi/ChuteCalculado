// Uso: npm run passeio
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { setTimeout as esperar } from 'node:timers/promises'
import { abrirApp, clicarEEsperarAviso, iniciarProcesso, irPara, lerBanco, matar, mudarRelogio, noPrazo, novaPastaDeDados, ocuparBanco } from './app.mjs'

const PRIMEIRA_VEZ = '2027-01-10T14:03:22.120Z'
const lerTexto = ({ navegador }) => navegador.executeScript("return document.querySelector('main').innerText", [])

test('M8_1 o banco nasce na primeira abertura, com a hora do relógio do teste, e continua igual na segunda', async (t) => {
  const dados = novaPastaDeDados(t)
  mudarRelogio(dados, PRIMEIRA_VEZ)
  await (await abrirApp(dados)).fechar()
  const antes = lerBanco(dados, 'SELECT * FROM aparelhos')
  assert.equal(antes.length, 1)
  assert.equal(antes[0].aconteceu_em, PRIMEIRA_VEZ)
  mudarRelogio(dados, '2027-01-11T08:00:00Z')
  await (await abrirApp(dados)).fechar()
  assert.deepEqual(lerBanco(dados, 'SELECT * FROM aparelhos'), antes)
})

// Conta o tempo até o arquivo aparecer, para as mortes caírem um pouco antes, na hora e um pouco depois
async function quandoOBancoNasce(dados) {
  const comecou = performance.now()
  const app = iniciarProcesso({ CHUTE_DADOS: dados })
  await noPrazo((async () => { while (!existsSync(join(dados, 'chute.db'))) await esperar(1) })(), 'o banco aparecer')
  const nasceuEmMs = performance.now() - comecou
  await matar(app)
  return nasceuEmMs
}

test('QA2-01 fechar à força enquanto o banco nasce não perde nem duplica nada', async (t) => {
  const nasceuEmMs = await quandoOBancoNasce(novaPastaDeDados(t))
  for (const diferenca of [-40, -15, 0, 15, 40]) {
    const dados = novaPastaDeDados(t)
    const app = iniciarProcesso({ CHUTE_DADOS: dados })
    await esperar(nasceuEmMs + diferenca)
    await matar(app)
    await (await abrirApp(dados)).fechar()
    assert.deepEqual(lerBanco(dados, 'PRAGMA integrity_check'), [{ integrity_check: 'ok' }])
    assert.equal(lerBanco(dados, 'SELECT * FROM aparelhos').length, 1, `morto ${nasceuEmMs + diferenca} ms depois de abrir`)
  }
})

test('QA2-08 banco estragado: o app abre, avisa e não mexe no arquivo', async (t) => {
  const dados = novaPastaDeDados(t, { erros: ['banco_NotADatabase'] })
  const estragado = 'isto não é um banco, mas pode ser recuperado '.repeat(200)
  writeFileSync(join(dados, 'chute.db'), estragado)
  const app = await abrirApp(dados)
  assert.match(await lerTexto(app), /Não consegui abrir os seus dados, e não mexi neles/)
  assert.ok(Number(app.letraDoAparelho) >= 1, 'o aviso saiu sem o tamanho de letra do aparelho')
  const espaco = await app.navegador.executeScript("return document.querySelector('.relatorio button').getBoundingClientRect().top - document.querySelector('main p').getBoundingClientRect().bottom", [])
  assert.ok(espaco >= 16, `o botão está a ${espaco} px do aviso`)
  await app.fotografar('dados-com-problema')
  await app.fechar()
  assert.equal(readFileSync(join(dados, 'chute.db'), 'utf8'), estragado)
})

test('QA2-08 banco que sumiu, com cópia guardada: o app avisa e não cria um vazio', async (t) => {
  const dados = novaPastaDeDados(t, { erros: ['banco_sumiu'] })
  mkdirSync(join(dados, 'copias'))
  writeFileSync(join(dados, 'copias', 'versao-0001.db'), 'a cópia')
  const app = await abrirApp(dados)
  assert.match(await lerTexto(app), /sumiu, e não criei outro no lugar/)
  await app.fechar()
  assert.ok(!existsSync(join(dados, 'chute.db')))
})

test('QA2-08 pasta do relatório que não dá para usar: o app avisa, e depois de consertar salva', async (t) => {
  const dados = novaPastaDeDados(t, { erros: ['relatorio_AlreadyExists'] })
  writeFileSync(join(dados, 'relatorios'), 'um arquivo no lugar da pasta')
  const app = await abrirApp(dados)
  await irPara(app, 'Configurações')
  assert.match(await clicarEEsperarAviso(app), /Não consegui salvar o relatório/)
  rmSync(join(dados, 'relatorios'))
  assert.match(await clicarEEsperarAviso(app), /Relatório salvo/)
  await app.fechar()
})

test('banco ocupado por outro programa: a tela diz que está abrindo, e abre quando ele solta', async (t) => {
  const dados = novaPastaDeDados(t)
  await (await abrirApp(dados)).fechar()
  const soltarBanco = ocuparBanco(dados)
  const app = await abrirApp(dados, { tela: '.espera' })
  await app.fotografar('abrindo')
  soltarBanco()
  await app.esperarTela('main')
  assert.match(await lerTexto(app), /O app está de pé/)
  await app.fechar()
})

test('hora do teste que não dá para ler fecha o app e diz por quê, em vez de usar a hora real', async (t) => {
  for (const hora of ['2027-13-10T00:00:00Z', Buffer.from('\ufeff2027-01-10T14:03:22Z', 'utf16le')]) {
    const dados = novaPastaDeDados(t)
    mudarRelogio(dados, hora)
    const { saida } = iniciarProcesso({ CHUTE_DADOS: dados })
    assert.notEqual(await noPrazo(saida.fim, 'o app fechar'), 0)
    assert.match(saida.erros, /relogio\.txt não tem uma hora/)
  }
})
