import { describe, expect, it, vi } from 'vitest'
import { fetchOfferFeed, validateFeedUrl } from './offerFeedUrl'

const url = 'https://feeds.example.org/authorized.json'
const json = (body: string) => new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8' } })

describe('authorized offer feed URL', () => {
  it('restricts URLs before making requests', async () => {
    const request = vi.fn<typeof fetch>()
    for (const value of ['http://feeds.example.org/a', 'https://user:secret@feeds.example.org/a', 'https://feeds.example.org/a?token=abc', 'https://feeds.example.org/a#x', 'https://127.0.0.1/a', 'https://printer.local/a', 'https://localhost/a', 'https://feeds.example.org:8443/a']) {
      await expect(fetchOfferFeed(value, undefined, request)).rejects.toThrow()
    }
    expect(request).not.toHaveBeenCalled()
    expect(validateFeedUrl(url)).toBe(url)
  })
  it('fetches public JSON without cookies, referrer or redirects', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(json('[]'))
    await expect(fetchOfferFeed(url, undefined, request)).resolves.toBe('[]')
    expect(request).toHaveBeenCalledWith(url, expect.objectContaining({ method: 'GET', credentials: 'omit', mode: 'cors', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store' }))
  })
  it('rejects HTML, HTTP errors and oversized bodies', async () => {
    const request = vi.fn<typeof fetch>()
    for (const response of [
      new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }),
      new Response('[]', { status: 403 }),
      json('x'.repeat(300001)),
      json('x'.repeat(100001)),
    ]) {
      request.mockResolvedValueOnce(response)
      await expect(fetchOfferFeed(url, undefined, request)).rejects.toThrow()
    }
  })
  it('passes a cancellation signal to fetch', async () => {
    const controller = new AbortController()
    controller.abort()
    const request = vi.fn<typeof fetch>().mockImplementation(async (_url, options) => {
      expect(options?.signal?.aborted).toBe(true)
      throw Error('aborted')
    })
    await expect(fetchOfferFeed(url, controller.signal, request)).rejects.toThrow()
  })
})
