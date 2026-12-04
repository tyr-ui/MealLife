type OcrWorker = { recognize: (image: Blob) => Promise<{ data: { text: string } }>; setParameters?: (parameters: Record<string, string>) => Promise<unknown>; terminate: () => Promise<unknown> }
type OcrApi = { createWorker: (lang: string, mode: number, options: Record<string, unknown>) => Promise<OcrWorker> }
type OcrWindow = Window & { Tesseract?: OcrApi }

export const maxOcrBytes = 12 * 1024 * 1024
export function checkReceiptImage(file: Pick<File, 'size' | 'type'>) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw Error('JPEG・PNG・WebP画像を選んでください。HEICはテキスト認識表示をご利用ください。')
  if (file.size <= 0 || file.size > maxOcrBytes) throw Error('画像は12MB以下にしてください。')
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

export async function recognizeReceiptImage(file: File, signal: AbortSignal): Promise<string> {
  checkReceiptImage(file)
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
    const result = await bounded(worker.recognize(file), signal, 90000)
    let text = result.data.text.trim()
    // Retry empty recognition only, using the same worker and image.
    if (!text && typeof worker.setParameters === 'function') {
      try {
        await bounded(worker.setParameters({tessedit_pageseg_mode:'11'}), signal, 5000)
        const retry = await bounded(worker.recognize(file), signal, 35000)
        text = retry.data.text.trim()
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
