import { z } from 'zod'

export function isRecipeUrl(value: string) {
  try {
    const url = new URL(value)
    return /^https?:\/\//i.test(value) && !/\s/u.test(value) &&
      !url.username && !url.password && Boolean(url.hostname)
  } catch {
    return false
  }
}

export const recipeLinkSchema = z.strictObject({
  id: z.uuid(),
  title: z.string().trim().min(1).max(80),
  url: z.string().trim().max(2048).refine(isRecipeUrl, { abort: true }),
  image: z.string().max(175_000).regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/).optional(),
})

export async function readRecipeImage(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 128 * 1024) {
    throw new Error('画像は128 KB以下のPNG、JPEG、WebPを選んでください。')
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  const webp = String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP'
  if (!(png && file.type === 'image/png' || jpeg && file.type === 'image/jpeg' || webp && file.type === 'image/webp')) {
    throw new Error('画像の内容が形式と一致しません。')
  }
  let data = ''
  for (let index = 0; index < bytes.length; index += 8192) {
    data += String.fromCharCode(...bytes.subarray(index, index + 8192))
  }
  return 'data:' + file.type + ';base64,' + btoa(data)
}
