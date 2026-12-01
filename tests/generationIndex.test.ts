import { describe, expect, it } from 'vitest'
import { activeGenerationIndex, appendGeneration, parseGenerationIndex } from '../src/data/generationHistory'

describe('長期履歴の世代索引', () => {
  const first = { id: 'first', cutoff: '2026-01-01' }
  const second = { id: 'second', cutoff: '2026-02-01' }

  it('繰越後の現行世代を照合し、古いロックを拒否する', () => {
    const original = appendGeneration(undefined, first)
    const index = appendGeneration(original, second)
    expect(original.generations).toEqual([first])
    expect(activeGenerationIndex({ mode: 'daily', trial: second.id, cutoff: second.cutoff, index })).toEqual(index)
    expect(() => activeGenerationIndex({ mode: 'daily', trial: first.id, cutoff: first.cutoff, index })).toThrow()
    expect(() => activeGenerationIndex({ mode: 'rollover', trial: second.id, cutoff: second.cutoff, index })).toThrow()
  })

  it('重複ID・逆順・欠落した世代数を拒否する', () => {
    const index = appendGeneration(undefined, first)
    expect(() => appendGeneration(index, { ...second, id: first.id })).toThrow()
    expect(() => appendGeneration(index, { ...second, cutoff: first.cutoff })).toThrow()
    expect(() => parseGenerationIndex({ ...index, revision: 2 })).toThrow()
  })

  it('120世代の上限を超える繰越を拒否する', () => {
    const generations = Array.from({ length: 120 }, (_, i) => ({
      id: 'generation-' + i,
      cutoff: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
    }))
    const index = parseGenerationIndex({ version: 1, revision: 120, generations })
    expect(() => appendGeneration(index, { id: 'overflow', cutoff: '2027-01-01' })).toThrow()
    expect(index.generations).toHaveLength(120)
  })
})
