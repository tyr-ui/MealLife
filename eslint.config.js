import js from '@eslint/js'
import tseslint from 'typescript-eslint'

export default [
  { ignores: ['dist/**', 'playwright-report/**', 'test-results/**', 'public/sw.js', 'public/ocr/**', 'public/ocr-staging/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
]
