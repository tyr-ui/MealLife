import { isRecipeUrl } from './recipeLinks'

// No external requests are made until a person follows the link.
// Only explicitly registered store names and catalog food names are included.
export const leafletDirectory = 'https://tokubai.co.jp/business_categories/supermarket'
export function purchaseSearchUrl(storeName: string, foodName = '', delivery = false) {
  const store = storeName.trim().slice(0,50)
  if (!store) return undefined
  const query = [store, foodName.trim().slice(0,100), delivery ? 'ネットスーパー 公式' : '店舗 チラシ 公式'].filter(Boolean).join(' ')
  const url = new URL('https://www.google.com/search')
  url.searchParams.set('q',query)
  return url.href
}
export function registeredPriceUrl(source: string | null | undefined) {
  return source && isRecipeUrl(source) ? source : undefined
}
