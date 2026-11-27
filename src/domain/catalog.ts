import composition from '../../data/food-composition.json'

export const meals = ['breakfast', 'lunch', 'dinner', 'bento'] as const
export type Meal = typeof meals[number]
export const mealLabels: Record<Meal, string> = {
  breakfast: '朝食', lunch: '昼食', dinner: '夕食', bento: '弁当',
}
export const locations = ['冷蔵', '冷凍', '常温'] as const
export type Location = typeof locations[number]
export const tools = ['コンロ', '電子レンジ'] as const
type Tool = typeof tools[number]

interface Food {
  name: string
  code: keyof typeof composition
  basis: string
  aisle: string
  pack: number
  location: Location
}

export const foods = {
  rice: { name: 'パックごはん', code: '01088', basis: '炊飯済み', aisle: '米・乾物', pack: 150, location: '常温' },
  oats: { name: 'オートミール', code: '01004', basis: '乾燥', aisle: '米・乾物', pack: 300, location: '常温' },
  tofu: { name: '絹ごし豆腐', code: '04033', basis: '製品', aisle: '豆腐・納豆', pack: 150, location: '冷蔵' },
  natto: { name: '納豆（たれなし）', code: '04046', basis: '製品', aisle: '豆腐・納豆', pack: 120, location: '冷蔵' },
  cabbage: { name: 'キャベツ', code: '06061', basis: '芯などを除いた生の可食部', aisle: '野菜・果物', pack: 250, location: '冷蔵' },
  cucumber: { name: 'きゅうり', code: '06065', basis: 'へたを除いた生の可食部', aisle: '野菜・果物', pack: 100, location: '冷蔵' },
  tomato: { name: 'トマト', code: '06182', basis: 'へたを除いた生の可食部', aisle: '野菜・果物', pack: 150, location: '冷蔵' },
  carrot: { name: 'にんじん', code: '06214', basis: '皮を除いた生の可食部', aisle: '野菜・果物', pack: 120, location: '冷蔵' },
  banana: { name: 'バナナ', code: '07107', basis: '皮を除いた生の可食部', aisle: '野菜・果物', pack: 100, location: '常温' },
  tuna: { name: 'ツナ水煮（ライト）', code: '10260', basis: '水煮の固形部', aisle: '缶詰', pack: 70, location: '常温' },
  yogurt: { name: 'プレーンヨーグルト', code: '13025', basis: '全脂無糖', aisle: '乳製品', pack: 400, location: '冷蔵' },
  oil: { name: 'オリーブ油', code: '14001', basis: '製品', aisle: '調味料', pack: 200, location: '常温' },
  soy: { name: 'こいくちしょうゆ', code: '17007', basis: '製品', aisle: '調味料', pack: 200, location: '常温' },
  salt: { name: '食塩', code: '17012', basis: '製品', aisle: '調味料', pack: 100, location: '常温' },
} as const satisfies Record<string, Food>
export type FoodId = keyof typeof foods
export function foodIds() {
  // Object.keys erases literal keys even for a fixed, local catalog.
  return Object.keys(foods) as FoodId[]
}

export const allergenFoods = {
  大豆: ['tofu', 'natto', 'soy'],
  小麦: ['soy', 'oats'],
  乳: ['yogurt'],
  魚: ['tuna'],
  バナナ: ['banana'],
} as const satisfies Record<string, readonly FoodId[]>
export type Allergen = keyof typeof allergenFoods
export const allergens = Object.keys(allergenFoods) as Allergen[]

export interface Recipe {
  id: string
  name: string
  minutes: number
  tools: readonly Tool[]
  meals: readonly Meal[]
  grams: Partial<Record<FoodId, number>>
  description: string
  steps: readonly string[]
}

export const recipes: readonly Recipe[] = [
  {
    id: 'banana-oats', name: 'バナナのヨーグルトオーツ', minutes: 8,
    tools: ['電子レンジ'], meals: ['breakfast'],
    grams: { oats: 40, banana: 80, yogurt: 100 },
    description: '温かいオーツに、バナナと無糖ヨーグルト。',
    steps: ['深めの耐熱容器にオートミールを入れ、水を加えて商品表示どおりに加熱する。', '皮をむいたバナナとヨーグルトを添える。'],
  },
  {
    id: 'natto-rice', name: '納豆ごはんとトマト', minutes: 6,
    tools: ['電子レンジ'], meals: ['breakfast', 'lunch', 'dinner'],
    grams: { rice: 150, natto: 40, tomato: 100, soy: 4 },
    description: '納豆をのせた温かいごはんにトマトを添える。',
    steps: ['パックごはんを商品表示どおりに加熱する。', '納豆にしょうゆを混ぜ、ごはんにのせる。洗って切ったトマトを添える。'],
  },
  {
    id: 'tuna-rice', name: 'ツナときゅうりのごはん', minutes: 8,
    tools: ['電子レンジ'], meals: ['lunch', 'dinner'],
    grams: { rice: 150, tuna: 70, cucumber: 80, soy: 4 },
    description: 'ツナのうま味と薄切りきゅうり。',
    steps: ['きゅうりを流水で洗って薄切りにし、汁を切ったツナとしょうゆであえる。', '商品表示どおりに温めたごはんに添えてすぐ食べる。'],
  },
  {
    id: 'tofu-soup', name: '豆腐とキャベツのスープごはん', minutes: 18,
    tools: ['コンロ', '電子レンジ'], meals: ['lunch', 'dinner'],
    grams: { rice: 150, tofu: 150, cabbage: 100, carrot: 40, soy: 6 },
    description: '豆腐と野菜を煮た、しょうゆ風味のスープ。',
    steps: ['洗った野菜の可食部を刻み、鍋にひたる量の水を入れて軟らかくなるまで煮る。', '豆腐としょうゆを加え、再び沸くまで加熱する。商品表示どおりに温めたごはんと食べる。'],
  },
  {
    id: 'tomato-tofu', name: 'トマトと豆腐の冷ややっこ', minutes: 8,
    tools: [], meals: ['lunch', 'dinner'],
    grams: { tofu: 150, tomato: 150, cucumber: 80, oil: 6, salt: 1 },
    description: '洗った野菜と冷たい豆腐をオリーブ油で。',
    steps: ['冷たいまま食べられる豆腐を用意する。トマトときゅうりを流水で洗って切る。', '豆腐に野菜を盛り、油と塩をかけてすぐ食べる。'],
  },
  {
    id: 'tuna-cabbage', name: 'ツナとキャベツの蒸し煮', minutes: 16,
    tools: ['コンロ', '電子レンジ'], meals: ['lunch', 'dinner', 'bento'],
    grams: { rice: 150, tuna: 70, cabbage: 100, carrot: 60, salt: 1 },
    description: '野菜とツナを蒸し煮にして、ごはんを添える。',
    steps: ['洗って細く切った野菜を少量の水でふたをして蒸し、軟らかくなったらツナと塩を加えてよく加熱し、水分を飛ばす。', 'パックごはんは商品表示どおりに加熱する。弁当には十分に冷ましてから詰め、保冷し、早めに食べる。'],
  },
  {
    id: 'tomato-oats', name: 'トマトのオートミール粥', minutes: 15,
    tools: ['コンロ'], meals: ['breakfast', 'lunch', 'dinner'],
    grams: { oats: 50, tomato: 150, oil: 5, salt: 1 },
    description: 'トマトとオーツを煮た、温かい塩味のお粥。',
    steps: ['トマトは流水で洗って切る。オーツとトマトを鍋に入れ、商品表示を目安に水を加えて煮る。', 'オーツに火が通ったら塩とオリーブ油で調える。'],
  },
]

export function findRecipe(id: string | null) {
  return recipes.find((recipe) => recipe.id === id)
}
