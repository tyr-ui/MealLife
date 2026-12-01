import { describe, expect, it } from 'vitest'
import { checkReceiptImage, maxOcrBytes } from './receiptImageOcr'

describe('receipt image OCR input', () => {
  it('accepts supported, nonempty images within the limit', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
      expect(() => checkReceiptImage({ type, size: maxOcrBytes })).not.toThrow()
    }
  })
  it('rejects unsupported and excessive inputs before loading the engine', () => {
    for (const type of ['image/heic', 'image/svg+xml', 'application/pdf', '']) {
      expect(() => checkReceiptImage({ type, size: 1 })).toThrow()
    }
    for (const size of [0, maxOcrBytes + 1]) {
      expect(() => checkReceiptImage({ type: 'image/jpeg', size })).toThrow()
    }
  })
})
