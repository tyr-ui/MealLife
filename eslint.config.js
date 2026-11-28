import js from '@eslint/js'
import tseslint from 'typescript-eslint'

export default [
  { ignores: ['dist/**', 'playwright-report/**', 'test-results/**', 'public/sw.js'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
]
