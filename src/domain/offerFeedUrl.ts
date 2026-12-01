// Only public, explicitly authorised JSON feeds. No cookies, tokens, proxies,
// redirects or scraping. Browser CORS is respected.
export function validateFeedUrl(value: string): string {
  const url = new URL(value.trim())
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.port ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname) ||
      /^\d/.test(url.hostname) || /\.(local|localhost|internal|test|invalid|example|lan|home|onion)$/i.test(url.hostname)) {
    throw Error('認証・クエリ・ポートのない公開HTTPSフィードURLを指定してください。')
  }
  return url.href
}

export async function fetchOfferFeed(value: string, signal?: AbortSignal, request: typeof fetch = fetch): Promise<string> {
  const url = validateFeedUrl(value)
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal?.addEventListener('abort', cancel, { once: true })
  if (signal?.aborted) cancel()
  const timer = setTimeout(cancel, 15000)
  try {
    const response = await request(url, {
      method: 'GET', mode: 'cors', credentials: 'omit', redirect: 'error',
      referrerPolicy: 'no-referrer', cache: 'no-store', signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) throw Error('取得に失敗しました。HTTP ' + response.status)
    if (!/^application\/(?:json|[\w.+-]+\+json)(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) throw Error('JSONの公開フィードのみ対応しています。通常のチラシページは取得しません。')
    if (Number(response.headers.get('content-length')) > 300000) throw Error('フィードは300KB以下にしてください。')
    if (!response.body) throw Error('データを読み取れませんでした。')
    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let bytes = 0
    let text = ''
    try {
      while (true) {
        const chunk = await reader.read()
        if (chunk.done) break
        bytes += chunk.value.byteLength
        if (bytes > 300000) throw Error('フィードは300KB以下にしてください。')
        text += decoder.decode(chunk.value, { stream: true })
        if (text.length > 100000) throw Error('フィードは10万文字以下にしてください。')
      }
      text += decoder.decode()
      if (text.length > 100000) throw Error('フィードは10万文字以下にしてください。')
      return text
    } finally { void reader.cancel().catch(() => undefined) }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}
