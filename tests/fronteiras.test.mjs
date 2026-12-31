// Uso: npm run regressao
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const COMENTARIO_RUST = /r(#*)"[\s\S]*?"\1|"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g
const COMENTARIO_TS = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g

// A segunda parte de cada um pega o `use` agrupado: `use std::{fs, net}` e `use std::process::{self, Command}`
const BANCO_OU_REDE_RUST = /\b(?:rusqlite|std::net|tokio::net|reqwest|ureq|axum|hyper)\b|\b(?:std|tokio)::\{[^;]*\bnet\b/g
const PROCESSO_RUST = /\b(?:(?:std::)?process::Command|tokio::process|tauri_plugin_shell)\b|\bprocess::\{[^}]*\bCommand\b|\btokio::\{[^;]*\bprocess\b/g
const PROIBIDO_TELA = /\bfetch\s*\(|\b(?:XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b|@tauri-apps\/plugin-sql|\bplugin-(?:shell|http)\b/g

const normalizar = (caminho) => caminho.replaceAll('\\', '/')
const estaEm = (modulo) => (caminho) => new RegExp(`(?:^|/)${modulo}/`).test(caminho)
const semComentarios = (codigo, ehRust) =>
  codigo.replace(ehRust ? COMENTARIO_RUST : COMENTARIO_TS, (trecho) => (trecho.startsWith('/') ? '' : trecho))

test('S0-21 detector acusa o que vem num `use` agrupado', () => {
  const arquivos = { 'src-tauri/src/lib.rs': 'use std::{fs, net::TcpStream};\nuse std::process::{self, Command};\nuse std::{env, fs};' }
  assert.equal(procurarViolacoes(arquivos, BANCO_OU_REDE_RUST, estaEm('m8_dados'), true).length, 1)
  assert.equal(procurarViolacoes(arquivos, PROCESSO_RUST, estaEm('m7_ia'), true).length, 1)
})

function procurarViolacoes(arquivos, padrao, permitido, ehRust) {
  const violacoes = []
  for (const [caminho, codigo] of Object.entries(arquivos)) {
    const normalizado = normalizar(caminho)
    if (permitido(normalizado)) continue
    const limpo = semComentarios(codigo, ehRust)
    for (const [trecho] of limpo.matchAll(padrao)) {
      violacoes.push(`${normalizado}: ${trecho.trim()}`)
    }
  }
  return violacoes
}

const lerTudo = (padrao) => Object.fromEntries(globSync(padrao).map((nome) => [nome, readFileSync(nome, 'utf8')]))

test('S0-21 nenhum arquivo Rust fora de m8_dados usa banco ou rede', () => {
  const arquivos = lerTudo('src-tauri/src/**/*.rs')
  assert.deepEqual(procurarViolacoes(arquivos, BANCO_OU_REDE_RUST, estaEm('m8_dados'), true), [])
})

test('S0-21 nenhum arquivo Rust fora de m7_ia executa processo ou shell', () => {
  const arquivos = lerTudo('src-tauri/src/**/*.rs')
  assert.deepEqual(procurarViolacoes(arquivos, PROCESSO_RUST, estaEm('m7_ia'), true), [])
})

test('S0-21 nenhum arquivo da tela usa rede, banco ou shell', () => {
  const arquivos = lerTudo('src/**/*.{ts,tsx}')
  assert.deepEqual(procurarViolacoes(arquivos, PROIBIDO_TELA, () => false, false), [])
})

test('S0-21 detector acusa banco e rede fora de m8_dados e ignora comentários', () => {
  const arquivos = {
    'src-tauri\\src\\m2_ciclo\\mod.rs': [
      'use rusqlite::Connection;',
      'use std::net::TcpListener;',
      'use tokio::net::TcpStream;',
      'reqwest::get("x"); ureq::get("y"); axum::Router::new(); hyper::Client::new();',
      '// rusqlite::open("comentado")',
      '/* std::net::UdpSocket */',
    ].join('\n'),
    'src-tauri\\src\\m8_dados\\banco.rs': 'use rusqlite::Connection; use reqwest::Client;',
  }
  const violacoes = procurarViolacoes(arquivos, BANCO_OU_REDE_RUST, estaEm('m8_dados'), true)
  assert.deepEqual(violacoes, [
    'src-tauri/src/m2_ciclo/mod.rs: rusqlite',
    'src-tauri/src/m2_ciclo/mod.rs: std::net',
    'src-tauri/src/m2_ciclo/mod.rs: tokio::net',
    'src-tauri/src/m2_ciclo/mod.rs: reqwest',
    'src-tauri/src/m2_ciclo/mod.rs: ureq',
    'src-tauri/src/m2_ciclo/mod.rs: axum',
    'src-tauri/src/m2_ciclo/mod.rs: hyper',
  ])
})

test('S0-21 detector acusa processo fora de m7_ia, permite id e ExitCode e ignora comentários', () => {
  const arquivos = {
    'src-tauri\\src\\pasta.rs': [
      'let pid = std::process::id();',
      'let fim = std::process::ExitCode::SUCCESS;',
      '// std::process::Command::new("comentado")',
      '/* tokio::process::Command */',
      'std::process::Command::new("a");',
      'process::Command::new("b");',
      'tokio::process::Command::new("c");',
      'tauri_plugin_shell::init();',
    ].join('\n'),
    'src-tauri\\src\\m7_ia\\cli.rs': 'std::process::Command::new("cli");',
  }
  const violacoes = procurarViolacoes(arquivos, PROCESSO_RUST, estaEm('m7_ia'), true)
  assert.deepEqual(violacoes, [
    'src-tauri/src/pasta.rs: std::process::Command',
    'src-tauri/src/pasta.rs: process::Command',
    'src-tauri/src/pasta.rs: tokio::process',
    'src-tauri/src/pasta.rs: tauri_plugin_shell',
  ])
})

test('S0-21 detector acusa rede, banco e shell na tela e ignora comentários', () => {
  const arquivos = {
    'src\\modulos\\m2_ciclo\\Tela.tsx': [
      "// fetch('comentado')",
      '/* new WebSocket("ws://x") */',
      "import '@tauri-apps/plugin-sql'",
      "import '@tauri-apps/plugin-shell'",
      "import '@tauri-apps/plugin-http'",
      "fetch('/api'); new XMLHttpRequest(); new WebSocket('ws://a'); new EventSource('/e'); navigator.sendBeacon('/b')",
    ].join('\n'),
  }
  const violacoes = procurarViolacoes(arquivos, PROIBIDO_TELA, () => false, false)
  assert.deepEqual(violacoes, [
    'src/modulos/m2_ciclo/Tela.tsx: @tauri-apps/plugin-sql',
    'src/modulos/m2_ciclo/Tela.tsx: plugin-shell',
    'src/modulos/m2_ciclo/Tela.tsx: plugin-http',
    'src/modulos/m2_ciclo/Tela.tsx: fetch(',
    'src/modulos/m2_ciclo/Tela.tsx: XMLHttpRequest',
    'src/modulos/m2_ciclo/Tela.tsx: WebSocket',
    'src/modulos/m2_ciclo/Tela.tsx: EventSource',
    'src/modulos/m2_ciclo/Tela.tsx: sendBeacon',
  ])
})
