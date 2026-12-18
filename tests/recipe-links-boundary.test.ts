import { describe, expect, it } from 'vitest'
import { isRecipeUrl, readRecipeImage, recipeLinkSchema } from '../src/domain/recipeLinks'

const validUuid = '11111111-2222-4333-8444-555555555555'

describe('レシピリンクの境界条件', () => {
  it('isRecipeUrlはhttp/httpsのみを許可し、空白混入・認証情報付きURL・相対URL・空文字を拒否する', () => {
    expect(isRecipeUrl('http://example.test/recipe')).toBe(true)
    expect(isRecipeUrl('HTTPS://example.test/path?q=1#top')).toBe(true)

    expect(isRecipeUrl('')).toBe(false)
    expect(isRecipeUrl('   ')).toBe(false)
    expect(isRecipeUrl('/recipes/1')).toBe(false)
    expect(isRecipeUrl('ftp://example.test/recipe')).toBe(false)
    expect(isRecipeUrl('javascript:alert(1)')).toBe(false)
    expect(isRecipeUrl('https://example.test/a b')).toBe(false)
    expect(isRecipeUrl(' https://example.test/recipe')).toBe(false)
    expect(isRecipeUrl('https://user:pass@example.test/recipe')).toBe(false)
    expect(isRecipeUrl('https://user@example.test/recipe')).toBe(false)
    expect(isRecipeUrl('https://')).toBe(false)
  })

  it('recipeLinkSchemaはtitle・urlのトリムと文字数上限および余分なキーを検証する', () => {
    const title80 = 'あ'.repeat(80)
    const urlBase = 'https://example.test/'
    const url2048 = urlBase + 'a'.repeat(2048 - urlBase.length)

    const parsed = recipeLinkSchema.parse({
      id: validUuid,
      title: `  ${title80}  `,
      url: `  ${url2048}  `,
    })
    expect(parsed.title).toBe(title80)
    expect(parsed.url).toBe(url2048)
    expect(parsed.url).toHaveLength(2048)

    expect(recipeLinkSchema.safeParse({
      id: validUuid,
      title: '   \u3000\t ',
      url: 'https://example.test/r',
    }).success).toBe(false)

    expect(recipeLinkSchema.safeParse({
      id: validUuid,
      title: 'あ'.repeat(81),
      url: 'https://example.test/r',
    }).success).toBe(false)

    expect(recipeLinkSchema.safeParse({
      id: validUuid,
      title: '架空の豚汁',
      url: url2048 + 'b',
    }).success).toBe(false)

    expect(recipeLinkSchema.safeParse({
      id: validUuid,
      title: '架空の豚汁',
      url: 'https://example.test/r',
      extra: 'unexpected',
    }).success).toBe(false)
  })

  it('recipeLinkSchemaのimageはpng/jpeg/webpのdata URI形式と175000文字上限のみを許可する', () => {
    const pngPrefix = 'data:image/png;base64,'
    const exactMaxImage = pngPrefix + 'A'.repeat(175_000 - pngPrefix.length)

    expect(recipeLinkSchema.safeParse({
      id: validUuid,
      title: '架空サラダ',
      url: 'https://example.test/salad',
      image: exactMaxImage,
    }).success).toBe(true)

    expect(recipeLinkSchema.safeParse({
      id: validUuid,
      title: '架空サラダ',
      url: 'https://example.test/salad',
      image: 'data:image/jpeg;base64,AAAA==',
    }).success).toBe(true)

    expect(recipeLinkSchema.safeParse({
      id: validUuid,
      title: '架空サラダ',
      url: 'https://example.test/salad',
      image: 'data:image/webp;base64,AA==',
    }).success).toBe(true)

    expect(recipeLinkSchema.safeParse({
      id: validUuid,
      title: '架空サラダ',
      url: 'https://example.test/salad',
      image: exactMaxImage + 'A',
    }).success).toBe(false)

    expect(recipeLinkSchema.safeParse({
      id: validUuid,
      title: '架空サラダ',
      url: 'https://example.test/salad',
      image: 'data:image/gif;base64,AAAA',
    }).success).toBe(false)

    expect(recipeLinkSchema.safeParse({
      id: validUuid,
      title: '架空サラダ',
      url: 'https://example.test/salad',
      image: 'data:image/png;base64,***',
    }).success).toBe(false)

    expect(recipeLinkSchema.safeParse({
      id: validUuid,
      title: '架空サラダ',
      url: 'https://example.test/salad',
      image: 'https://example.test/salad.png',
    }).success).toBe(false)
  })

  it('readRecipeImageは許可形式のシグネチャ・128KB境界を検証しdata URIに変換する', async () => {
    // Signature/size fixtures only; these bytes are not decodable image fixtures.
    const exactBytes = new Uint8Array(128 * 1024)
    exactBytes.set([0x89, 0x50, 0x4e, 0x47], 0)
    const exactPng = new File([exactBytes], 'sample.png', { type: 'image/png' })
    const pngDataUri = await readRecipeImage(exactPng)
    expect(pngDataUri.startsWith('data:image/png;base64,')).toBe(true)
    expect(recipeLinkSchema.safeParse({
      id: validUuid,
      title: '架空スープ',
      url: 'https://example.test/soup',
      image: pngDataUri,
    }).success).toBe(true)

    const jpegFile = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'sample.jpg', { type: 'image/jpeg' })
    expect(await readRecipeImage(jpegFile)).toBe('data:image/jpeg;base64,/9j/4A==')

    const webpBytes = new Uint8Array(12)
    webpBytes.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], 0)
    const webpFile = new File([webpBytes], 'sample.webp', { type: 'image/webp' })
    expect(await readRecipeImage(webpFile)).toBe('data:image/webp;base64,UklGRgAAAABXRUJQ')

    const overBytes = new Uint8Array(128 * 1024 + 1)
    overBytes.set([0x89, 0x50, 0x4e, 0x47], 0)
    await expect(readRecipeImage(new File([overBytes], 'over.png', { type: 'image/png' })))
      .rejects.toThrow('画像は128 KB以下のPNG、JPEG、WebPを選んでください。')

    await expect(readRecipeImage(new File([new Uint8Array([0x47, 0x49, 0x46, 0x38])], 'sample.gif', { type: 'image/gif' })))
      .rejects.toThrow('画像は128 KB以下のPNG、JPEG、WebPを選んでください。')

    await expect(readRecipeImage(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'mismatch.jpg', { type: 'image/jpeg' })))
      .rejects.toThrow('画像の内容が形式と一致しません。')
  })
})
