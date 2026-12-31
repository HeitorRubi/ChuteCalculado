// Uso: npm run regressao
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const { app, build } = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))

test('S0-R002 o bloqueio de rede do WebView2 deixa passar o endereço do tauri dev', () => {
  const [regras] = app.windows.map((janela) => janela.additionalBrowserArgs.match(/--host-resolver-rules="([^"]*)"/)[1])
  assert.match(regras, /MAP \* ~NOTFOUND/)
  assert.ok(regras.includes(`EXCLUDE ${new URL(build.devUrl).hostname}`), regras)
})
