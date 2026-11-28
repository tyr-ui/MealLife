// Japanese Dietary Reference Intakes 2025, pp. 103, 144, 283.
// Values are for generally healthy adults; energy, clinical limits and pregnancy are separate.
export const adultAgeBands = ['18〜29歳', '30〜49歳', '50〜64歳', '65〜74歳', '75歳以上'] as const
type AgeBand = typeof adultAgeBands[number]
export const referenceSexes = ['男性', '女性'] as const
type ReferenceSex = typeof referenceSexes[number]
type Reference = { protein: number; fiber: number; calcium: number }

const table: Record<ReferenceSex, Record<AgeBand, Reference>> = {
  男性: {
    '18〜29歳': { protein: 65, fiber: 20, calcium: 800 },
    '30〜49歳': { protein: 65, fiber: 22, calcium: 750 },
    '50〜64歳': { protein: 65, fiber: 22, calcium: 750 },
    '65〜74歳': { protein: 60, fiber: 21, calcium: 750 },
    '75歳以上': { protein: 60, fiber: 20, calcium: 750 },
  },
  女性: {
    '18〜29歳': { protein: 50, fiber: 18, calcium: 650 },
    '30〜49歳': { protein: 50, fiber: 18, calcium: 650 },
    '50〜64歳': { protein: 50, fiber: 18, calcium: 650 },
    '65〜74歳': { protein: 50, fiber: 18, calcium: 650 },
    '75歳以上': { protein: 50, fiber: 17, calcium: 600 },
  },
}

export function adultReference(age: string, sex: string): Reference | undefined {
  const validAge = adultAgeBands.find((item) => item === age)
  const validSex = referenceSexes.find((item) => item === sex)
  return validAge && validSex ? table[validSex][validAge] : undefined
}
