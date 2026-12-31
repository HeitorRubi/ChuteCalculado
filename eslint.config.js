import js from '@eslint/js'
import { defineConfig } from 'eslint/config'
import { builtinRules } from 'eslint/use-at-your-own-risk'
import tseslint from 'typescript-eslint'

const MAX_LINHAS_FUNCAO = 40
const MAX_LINHAS_COMPONENTE = 100
const MAX_PARAMETROS = 4

const IGNORADOS = [
  'dist',
  'node_modules',
  'src-tauri',
  'scripts',
  'docs',
  'artifacts',
  'graphify-out',
  '.claude',
  '.alethe',
  'Base Conhecimento',
].map((pasta) => `${pasta}/**`)

const REGRAS_CATCH_VAZIO = [
  {
    selector: 'CatchClause > BlockStatement.body[body.length=0]',
    message: 'Não engula o erro em catch vazio: trate ou devolva o erro com contexto.',
  },
  {
    selector:
      'CallExpression[callee.property.name="catch"] > ArrowFunctionExpression.arguments > BlockStatement.body[body.length=0]',
    message: 'Não engula o erro em .catch(() => {}): trate ou devolva o erro com contexto.',
  },
  {
    selector:
      'CallExpression[callee.property.name="catch"] > FunctionExpression.arguments > BlockStatement.body[body.length=0]',
    message: 'Não engula o erro em .catch(function () {}): trate ou devolva o erro com contexto.',
  },
  {
    selector:
      'CallExpression[callee.property.name="catch"] > ArrowFunctionExpression.arguments:matches([body.name="undefined"], [body.raw="null"])',
    message: 'Não engula o erro em .catch(() => null): trate ou devolva o erro com contexto.',
  },
]

const limiteLinhas = (max) => [
  'error',
  { max, skipBlankLines: true, skipComments: true },
]

const ehComponente = (no) => /^[A-Z]/.test(no.id?.name ?? no.parent.id?.name ?? '')

// A regra do ESLint tem um limite só por arquivo. Esta cópia cobra o limite menor do que não é componente no .tsx
const regraDeLinhas = builtinRules.get('max-lines-per-function')
const linhasForaDeComponente = {
  meta: regraDeLinhas.meta,
  create: (contexto) =>
    regraDeLinhas.create(
      Object.create(contexto, {
        report: { value: (aviso) => ehComponente(aviso.node) || contexto.report(aviso) },
      }),
    ),
}

export default defineConfig(
  { ignores: IGNORADOS },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    rules: {
      'max-lines-per-function': limiteLinhas(MAX_LINHAS_FUNCAO),
      'max-params': ['error', MAX_PARAMETROS],
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-restricted-syntax': ['error', ...REGRAS_CATCH_VAZIO],
    },
  },
  {
    files: ['**/*.tsx'],
    plugins: { chute: { rules: { 'linhas-fora-de-componente': linhasForaDeComponente } } },
    rules: {
      'max-lines-per-function': limiteLinhas(MAX_LINHAS_COMPONENTE),
      'chute/linhas-fora-de-componente': limiteLinhas(MAX_LINHAS_FUNCAO),
    },
  },
  {
    files: ['**/*.test.{ts,tsx}'],
    rules: {
      'max-lines-per-function': 'off',
      'chute/linhas-fora-de-componente': 'off',
      'no-restricted-syntax': 'off',
    },
  },
)
