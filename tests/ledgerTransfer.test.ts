import { describe, expect, it } from 'vitest'
import { formatLedgerTransfer, parseLedgerTransfer } from '../src/domain/ledgerTransfer'

const sample = { date:'2026-12-01',store:'架空スーパー',receiptTotal:1500,foodSubtotal:1002 }

describe('versioned household ledger transfer',()=>{
 it('preserves date, merchant, total and food split in one text',()=>{
  const text = formatLedgerTransfer(sample)
  expect(text.split('\n').slice(0,2)).toEqual(['2026-12-01','合計 1500円'])
  expect(parseLedgerTransfer(text)).toEqual({version:1,currency:'JPY',...sample})
  expect(parseLedgerTransfer(text.replaceAll('\n','\r\n'))).toEqual({version:1,currency:'JPY',...sample})
 })
 it('rejects contradictory amounts, invalid dates and unsupported version',()=>{
  const text=formatLedgerTransfer(sample)
  for(const raw of [text.replace('合計 1500円','合計 1501円'),text.replace('"version":1','"version":2'),text.replace('"foodSubtotal":1002','"foodSubtotal":1501'),text.replaceAll('2026-12-01','2026-02-30'),text+'\nextra']) expect(()=>parseLedgerTransfer(raw)).toThrow()
 })
 it('rejects extra data and normalizes multiline merchant names',()=>{
  const text=formatLedgerTransfer({...sample,store:'架空\nスーパー'})
  expect(parseLedgerTransfer(text).store).toBe('架空 スーパー')
  expect(()=>parseLedgerTransfer(text.replace('"currency":"JPY"','"currency":"JPY","health":"dummy"'))).toThrow()
  expect(()=>parseLedgerTransfer('x'.repeat(2001))).toThrow()
  expect(()=>formatLedgerTransfer({...sample,foodSubtotal:1501})).toThrow()
 })
})
