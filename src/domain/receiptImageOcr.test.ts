import { describe, expect, it } from 'vitest'
import { checkReceiptImage, maxOcrBytes, receiptImageType, recognizeReceiptImage } from './receiptImageOcr'

describe('receipt image OCR input', () => {
  it('accepts supported, nonempty images within the limit', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp', '', 'application/octet-stream']) {
      expect(() => checkReceiptImage({ type, size: maxOcrBytes })).not.toThrow()
    }
  })
  it('rejects unsupported and excessive inputs before loading the engine', () => {
    for (const type of ['image/heic', 'image/svg+xml', 'application/pdf']) {
      expect(() => checkReceiptImage({ type, size: 1 })).toThrow()
    }
    for (const size of [0, maxOcrBytes + 1]) {
      expect(() => checkReceiptImage({ type: 'image/jpeg', size })).toThrow()
    }
  })
})

it('識別情報は画像のシグネチャから判定し、偽装や短いヘッダーを拒否する',async()=>{
 const png=[137,80,78,71,13,10,26,10]
 expect(receiptImageType(Uint8Array.from(png))).toBe('image/png')
 expect(receiptImageType(Uint8Array.from([255,216,255]))).toBe('image/jpeg')
 expect(receiptImageType(Uint8Array.from([82,73,70,70,0,0,0,0,87,69,66,80]))).toBe('image/webp')
 expect(receiptImageType(Uint8Array.from(png.slice(0,4)))).toBe('')
 expect(receiptImageType(Uint8Array.from([37,80,68,70]))).toBe('')
 // Reject before accessing the browser document or loading the OCR worker.
 const fake=new Blob(['%PDF'],{type:'image/png'}) as File
 await expect(recognizeReceiptImage(fake,new AbortController().signal)).rejects.toThrow('JPEG・PNG・WebP')
})
