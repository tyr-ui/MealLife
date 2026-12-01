// Fetch only pinned, published npm archives at build time; never from the client.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'

const scratch = mkdtempSync(join(tmpdir(), 'meallife-ocr-'))
const stage = resolve('public/ocr-staging')
const target = resolve('public/ocr')
const archives = [
  { spec: 'tesseract.js@6.0.0', files: {
    'dist/tesseract.min.js': 'tesseract.min.js', 'dist/worker.min.js': 'worker.min.js', 'LICENSE.md': 'LICENSE-tesseract.md',
  } },
  { spec: 'tesseract.js-core@6.0.0', files: {
    'tesseract-core-lstm.wasm.js': 'core/tesseract-core-lstm.wasm.js',
    'tesseract-core-simd-lstm.wasm.js': 'core/tesseract-core-simd-lstm.wasm.js',
    'LICENSE': 'LICENSE-core',
  } },
  { spec: '@tesseract.js-data/jpn@1.0.0', files: {
    '4.0.0_best_int/jpn.traineddata.gz': 'lang/jpn.traineddata.gz', 'README.md': 'README-jpn.md',
  } },
]
try {
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(join(stage, 'core'), { recursive: true })
  mkdirSync(join(stage, 'lang'), { recursive: true })
  const manifest = []
  for (const archive of archives) {
    const npm = process.env.npm_execpath
    if (!npm) throw Error('Run npm run prepare:ocr.')
    const output = execFileSync(process.execPath, [npm, 'pack', archive.spec, '--ignore-scripts', '--json', '--registry=https://registry.npmjs.org', '--pack-destination', scratch], { encoding: 'utf8', timeout: 180000 })
    const packed = JSON.parse(output)[0]
    if (!packed?.filename || !packed.integrity || !packed.filename.endsWith('.tgz') || packed.filename.includes('/') || packed.filename.includes('\\')) throw Error('Unexpected npm pack result.')
    manifest.push({ package: archive.spec, integrity: packed.integrity })
    for (const [source, destination] of Object.entries(archive.files)) {
      const data = execFileSync('tar', ['-xOf', join(scratch, packed.filename), 'package/' + source], { maxBuffer: 25 * 1024 * 1024 })
      if (!data.length) throw Error('Empty OCR asset: ' + source)
      writeFileSync(join(stage, destination), data)
    }
  }
  writeFileSync(join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2))
  rmSync(target, { recursive: true, force: true })
  renameSync(stage, target)
} finally {
  rmSync(scratch, { recursive: true, force: true })
  rmSync(stage, { recursive: true, force: true })
}
