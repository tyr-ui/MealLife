import { describe, expect, it } from 'vitest'
import { leafletDirectory, purchaseSearchUrl, registeredPriceUrl } from '../src/domain/purchaseLinks'

describe('購入リンクの境界条件', () => {
  it('空白のみの店舗名はundefinedを返し、前後空白はトリムして検索URLを生成する', () => {
    expect(leafletDirectory).toBe('https://tokubai.co.jp/business_categories/supermarket')
    expect(purchaseSearchUrl('')).toBeUndefined()
    expect(purchaseSearchUrl('   \u3000\t\n  ')).toBeUndefined()
    expect(purchaseSearchUrl('   ', '架空牛乳')).toBeUndefined()

    const withoutFood = purchaseSearchUrl('  架空ストア  ', '  \u3000  ')
    expect(withoutFood).toBeDefined()
    expect(new URL(withoutFood!).searchParams.get('q')).toBe('架空ストア 店舗 チラシ 公式')
  })

  it('店舗名は50文字、食品名は100文字で切り詰めてクエリに含める', () => {
    const exactStore = '店'.repeat(50)
    const exactFood = '食'.repeat(100)
    const exactUrl = purchaseSearchUrl(exactStore, exactFood)
    expect(exactUrl).toBeDefined()
    expect(new URL(exactUrl!).searchParams.get('q')).toBe(`${exactStore} ${exactFood} 店舗 チラシ 公式`)

    const overUrl = purchaseSearchUrl(`  ${'店'.repeat(55)}  `, `  ${'食'.repeat(105)}  `)
    expect(overUrl).toBeDefined()
    const query = new URL(overUrl!).searchParams.get('q')
    expect(query).toBe(`${'店'.repeat(50)} ${'食'.repeat(100)} 店舗 チラシ 公式`)
    const [storePart, foodPart] = query!.split(' ')
    expect(storePart).toHaveLength(50)
    expect(foodPart).toHaveLength(100)
  })

  it('deliveryの有無で検索クエリの末尾語句を切り替え、特殊文字を安全にエンコードする', () => {
    const inStore = new URL(purchaseSearchUrl('架空スーパー&市場', '牛乳 1L+特売', false)!)
    const delivery = new URL(purchaseSearchUrl('架空スーパー&市場', '牛乳 1L+特売', true)!)

    expect(inStore.origin).toBe('https://www.google.com')
    expect(inStore.pathname).toBe('/search')
    expect(inStore.searchParams.get('q')).toBe('架空スーパー&市場 牛乳 1L+特売 店舗 チラシ 公式')

    expect(delivery.origin).toBe('https://www.google.com')
    expect(delivery.pathname).toBe('/search')
    expect(delivery.searchParams.get('q')).toBe('架空スーパー&市場 牛乳 1L+特売 ネットスーパー 公式')
  })

  it('registeredPriceUrlは有効なhttp/https URLのみを通し、null・空文字・認証情報付き・空白入りを拒否する', () => {
    expect(registeredPriceUrl('https://example.com/price?id=10')).toBe('https://example.com/price?id=10')
    expect(registeredPriceUrl('HTTP://example.com/item')).toBe('HTTP://example.com/item')

    expect(registeredPriceUrl(null)).toBeUndefined()
    expect(registeredPriceUrl(undefined)).toBeUndefined()
    expect(registeredPriceUrl('')).toBeUndefined()
    expect(registeredPriceUrl('   ')).toBeUndefined()
    expect(registeredPriceUrl('ftp://example.com/price')).toBeUndefined()
    expect(registeredPriceUrl('javascript:alert(1)')).toBeUndefined()
    expect(registeredPriceUrl('https://user:pass@example.com/price')).toBeUndefined()
    expect(registeredPriceUrl('https://user@example.com/price')).toBeUndefined()
    expect(registeredPriceUrl('https://example.com/a b')).toBeUndefined()
    expect(registeredPriceUrl('https://example.com/\u3000')).toBeUndefined()
    expect(registeredPriceUrl('not-a-url')).toBeUndefined()
  })
})
