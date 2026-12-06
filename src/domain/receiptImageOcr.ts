import { parseReceiptText } from './receiptText'

type OcrWorker = { recognize: (image: Blob) => Promise<{ data: { text: string } }>; setParameters?: (parameters: Record<string, string>) => Promise<unknown>; terminate: () => Promise<unknown> }
type OcrApi = { createWorker: (lang: string, mode: number, options: Record<string, unknown>) => Promise<OcrWorker> }
type OcrWindow = Window & { Tesseract?: OcrApi }

export const maxOcrBytes = 12 * 1024 * 1024
export const receiptImageAccept = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp'
const supportedImageTypes = new Set(['image/jpeg','image/png','image/webp'])
const imageFormatError = () => Error('JPEG・PNG・WebP画像を選んでください。HEICはテキスト認識表示をご利用ください。')
export function checkReceiptImage(file: Pick<File, 'size' | 'type'>) {
  if (!supportedImageTypes.has(file.type) && file.type !== '' && file.type !== 'application/octet-stream') throw imageFormatError()
  if (file.size <= 0 || file.size > maxOcrBytes) throw Error('画像は12MB以下にしてください。')
}
export function receiptImageType(header: Uint8Array): string {
  const matches = (bytes: number[], start=0) => bytes.every((byte,i)=>header[start+i]===byte)
  if(matches([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))return 'image/png'
  if(matches([0xff,0xd8,0xff]))return 'image/jpeg'
  if(matches([0x52,0x49,0x46,0x46])&&matches([0x57,0x45,0x42,0x50],8))return 'image/webp'
  return ''
}
export async function imageWithKnownType(file: File, signal: AbortSignal): Promise<Blob> {
  checkReceiptImage(file)
  const header=new Uint8Array(await bounded(file.slice(0,12).arrayBuffer(),signal,5000))
  const type=receiptImageType(header)
  if(!type)throw imageFormatError()
  return file.type===type?file:file.slice(0,file.size,type)
}

function bounded<T>(promise: Promise<T>, signal: AbortSignal, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort', cancel) }
    const cancel = () => { cleanup(); reject(Error('読み取りを中止しました。')) }
    const timer = setTimeout(() => { cleanup(); reject(Error('読み取りが時間内に完了しませんでした。')) }, ms)
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) cancel()
    promise.then(value => { cleanup(); resolve(value) }, error => { cleanup(); reject(error) })
  })
}

let loader: Promise<OcrApi> | undefined
function loadApi(base: URL): Promise<OcrApi> {
  if (!loader) loader = new Promise<OcrApi>((resolve, reject) => {
    const script = document.createElement('script')
    const timeout = setTimeout(() => fail(), 20000)
    function fail() { clearTimeout(timeout); script.remove(); reject(Error('OCRエンジンを読み込めません。通信を確認してください。')) }
    script.src = new URL('tesseract.min.js', base).href
    script.onload = () => {
      clearTimeout(timeout)
      const api = (window as OcrWindow).Tesseract
      if (!api) fail()
      else resolve(api)
    }
    script.onerror = fail
    document.head.append(script)
  }).catch(error => { loader = undefined; throw error })
  return loader
}

export function hasReceiptCandidates(text: string): boolean {
  try { return parseReceiptText(text).length > 0 } catch { return false }
}

export async function recognizeReceiptImage(file: File, signal: AbortSignal): Promise<string> {
  const image=await imageWithKnownType(file,signal)
  if(signal.aborted)throw Error('読み取りを中止しました。')
  const base = new URL('ocr/', document.baseURI)
  if (base.origin !== window.location.origin) throw Error('同一配信元のOCR資材だけを使用します。')
  const api = await bounded(loadApi(base), signal, 25000)
  let worker: OcrWorker | undefined
  let accepting = true
  const initialization = api.createWorker('jpn', 1, {
    workerPath: new URL('worker.min.js', base).href,
    corePath: new URL('core/', base).href,
    langPath: new URL('lang', base).href,
    workerBlobURL: false, cacheMethod: 'none', gzip: true,
  })
  void initialization.then(w => { if (!accepting) void w.terminate().catch(() => undefined) }, () => undefined)
  try {
    worker = await bounded(initialization, signal, 60000)
    if (signal.aborted) throw Error('読み取りを中止しました。')
    const result = await bounded(worker.recognize(image), signal, 90000)
    let text = result.data.text.trim()
    // Retry empty or unclassified recognition once, preserving the original
    // text unless the alternate pass is more useful for manual review.
    if (text.length <= 20000 && !hasReceiptCandidates(text) && typeof worker.setParameters === 'function') {
      try {
        await bounded(worker.setParameters({tessedit_pageseg_mode:'11'}), signal, 5000)
        const retry = await bounded(worker.recognize(image), signal, 35000)
        const alternate = retry.data.text.trim()
        if (alternate.length <= 20000 && alternate && (!text || hasReceiptCandidates(alternate))) text = alternate
      } catch (error) {
        if (signal.aborted) throw error
      }
    }
    if (signal.aborted) throw Error('読み取りを中止しました。')
    if (!text) throw Error('文字が認識できませんでした。')
    if (text.length > 20000) throw Error('認識結果が長すぎます。画像を分けてください。')
    return text
  } finally {
    accepting = false
    if (worker) void worker.terminate().catch(() => undefined)
  }
}
