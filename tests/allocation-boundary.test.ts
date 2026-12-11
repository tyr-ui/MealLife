import { it } from 'vitest'
import assert from 'node:assert/strict';
import { inventoryPool, allocate } from '../src/domain/allocation';
import type { Lot } from '../src/domain/state';
type TestLot = Pick<Lot, 'id' | 'foodId' | 'grams' | 'at' | 'countId'> & { expiry?: {date: string} };
const lot = ({expiry, ...value}: TestLot): Lot => ({...value, measured: true, location: '冷蔵', expiry: expiry ? {kind: '賞味期限', date: expiry.date} : null, opened: null, source: 'manual'});

it('inventoryPoolはgramsがnullや0以下を除外し期限・at・id順で並べる', () => {
  const lots: TestLot[] = [
    { id: 'lot-null', foodId: 'rice', grams: null, at: '2026-01-01T00:00:00Z' },
    { id: 'lot-zero', foodId: 'rice', grams: 0, at: '2026-01-01T00:00:00Z' },
    { id: 'lot-noexp', foodId: 'rice', grams: 100, at: '2026-01-01T00:00:00Z' },
    { id: 'lot-b', foodId: 'rice', grams: 50, at: '2026-01-02T00:00:00Z', expiry: { date: '2026-05-10' } },
    { id: 'lot-a2', foodId: 'rice', grams: 50, at: '2026-01-01T00:00:00Z', expiry: { date: '2026-05-10' } },
    { id: 'lot-a1', foodId: 'rice', grams: 50, at: '2026-01-01T00:00:00Z', expiry: { date: '2026-05-10' } },
  ];
  const pool = inventoryPool(lots.map(lot));
  assert.deepEqual(pool.map((p) => p.lot.id), ['lot-a1', 'lot-a2', 'lot-b', 'lot-noexp']);
});

it('allocateは期限切れlotを除外し当日期限は使用できる', () => {
  const pool = inventoryPool([
    { id: 'expired', foodId: 'milk', grams: 200, at: '2026-01-01T00:00:00Z', expiry: { date: '2026-05-09' } },
    { id: 'today', foodId: 'milk', grams: 150, at: '2026-01-02T00:00:00Z', expiry: { date: '2026-05-10' } },
  ].map(value=>lot(value as TestLot)));
  const res = allocate(pool, 'milk', 100, '2026-05-10');
  assert.equal(res.missing, 0);
  assert.deepEqual(res.uses, [{ lotId: 'today', grams: 100, countId: undefined }]);
  assert.equal(pool[1]!.remaining, 50);
});

it('allocateは部分消費でremainingを減らし別foodIdを無視する', () => {
  const pool = inventoryPool([
    { id: 'other', foodId: 'bread', grams: 300, at: '2026-01-01T00:00:00Z', countId: 'c0' },
    { id: 'r1', foodId: 'rice', grams: 80, at: '2026-01-01T00:00:00Z', countId: 'c1' },
    { id: 'r2', foodId: 'rice', grams: 100, at: '2026-01-02T00:00:00Z', countId: 'c2' },
  ].map(value=>lot(value as TestLot)));
  const res = allocate(pool, 'rice', 120, '2026-05-10');
  assert.equal(res.missing, 0);
  assert.deepEqual(res.uses, [
    { lotId: 'r1', grams: 80, countId: 'c1' },
    { lotId: 'r2', grams: 40, countId: 'c2' },
  ]);
  assert.equal(pool[0]!.remaining, 300);
  assert.equal(pool[1]!.remaining, 0);
  assert.equal(pool[2]!.remaining, 60);
});

it('allocateは在庫不足時にmissingを返しamount0では消費しない', () => {
  const pool = inventoryPool([
    { id: 'r1', foodId: 'rice', grams: 50, at: '2026-01-01T00:00:00Z' },
  ].map(value=>lot(value as TestLot)));
  const zeroRes = allocate(pool, 'rice', 0, '2026-05-10');
  assert.deepEqual(zeroRes, { missing: 0, uses: [] });
  assert.equal(pool[0]!.remaining, 50);

  const shortRes = allocate(pool, 'rice', 90, '2026-05-10');
  assert.equal(shortRes.missing, 40);
  assert.deepEqual(shortRes.uses, [{ lotId: 'r1', grams: 50, countId: undefined }]);
  assert.equal(pool[0]!.remaining, 0);
});
