import composition from '../../data/food-composition.json' with { type: 'json' }
import { householdRecipes } from './householdRecipes'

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
  pasta: { name: '乾燥スパゲッティ', code: '01063', basis: 'ゆでる前の乾燥重量', aisle: '麺', pack: 500, location: '常温' },
  milk: { name: '普通牛乳', code: '13003', basis: '製品の重量g（mlではない）', aisle: '乳製品', pack: 1000, location: '冷蔵' },
  maitake: { name: 'まいたけ', code: '08028', basis: '石づきを除いた生の可食部', aisle: '野菜・果物', pack: 90, location: '冷蔵' },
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
  brownRice: { name: 'パック玄米', code: '01085', basis: '炊飯済みの玄米', aisle: '米・乾物', pack: 150, location: '常温' },
  bread: { name: '角食パン', code: '01026', basis: '焼く前の製品', aisle: 'パン', pack: 360, location: '常温' },
  udon: { name: 'ゆでうどん', code: '01039', basis: 'ゆでた麺の正味', aisle: '麺', pack: 200, location: '冷蔵' },
  potato: { name: 'じゃがいも', code: '02017', basis: '皮・芽を除いた生の可食部', aisle: '野菜・果物', pack: 300, location: '常温' },
  starch: { name: '片栗粉', code: '02034', basis: 'じゃがいもでん粉', aisle: '米・乾物', pack: 200, location: '常温' },
  sugar: { name: '上白糖', code: '03003', basis: '製品', aisle: '調味料', pack: 500, location: '常温' },
  firmTofu: { name: '木綿豆腐', code: '04032', basis: '製品', aisle: '豆腐・納豆', pack: 300, location: '冷蔵' },
  aburaage: { name: '油揚げ', code: '04040', basis: '油抜き前の製品', aisle: '豆腐・納豆', pack: 60, location: '冷蔵' },
  sesame: { name: 'いりごま', code: '05018', basis: 'いりごまの正味', aisle: '米・乾物', pack: 50, location: '常温' },
  komatsuna: { name: '小松菜', code: '06086', basis: '根元を除いた生の可食部', aisle: '野菜・果物', pack: 170, location: '冷蔵' },
  ginger: { name: 'しょうが', code: '06103', basis: '皮を除いた生の可食部', aisle: '野菜・果物', pack: 40, location: '冷蔵' },
  daikon: { name: '大根', code: '06134', basis: '皮を除いた生の根', aisle: '野菜・果物', pack: 350, location: '冷蔵' },
  onion: { name: 'たまねぎ', code: '06153', basis: '皮と根を除いた生の可食部', aisle: '野菜・果物', pack: 180, location: '常温' },
  corn: { name: '冷凍コーン', code: '06178', basis: '冷凍の粒', aisle: '冷凍食品', pack: 250, location: '冷凍' },
  eggplant: { name: 'なす', code: '06191', basis: 'へたを除いた生の可食部', aisle: '野菜・果物', pack: 220, location: '冷蔵' },
  pepper: { name: 'ピーマン', code: '06245', basis: '種とへたを除いた生の可食部', aisle: '野菜・果物', pack: 120, location: '冷蔵' },
  broccoli: { name: 'ブロッコリー', code: '06263', basis: '切り分けた生の花序', aisle: '野菜・果物', pack: 170, location: '冷蔵' },
  spinach: { name: '冷凍ほうれん草', code: '06269', basis: '冷凍の葉', aisle: '冷凍食品', pack: 200, location: '冷凍' },
  pumpkin: { name: '冷凍かぼちゃ', code: '06050', basis: '冷凍の可食部', aisle: '冷凍食品', pack: 300, location: '冷凍' },
  shimeji: { name: 'ぶなしめじ', code: '08016', basis: '石づきを除いた生の可食部', aisle: '野菜・果物', pack: 90, location: '冷蔵' },
  seaweed: { name: 'カットわかめ', code: '09044', basis: '乾燥、水戻し前', aisle: '米・乾物', pack: 25, location: '常温' },
  nori: { name: '焼きのり', code: '09004', basis: '味付けなしの製品', aisle: '米・乾物', pack: 24, location: '常温' },
  salmon: { name: '生鮭（しろさけ）', code: '10134', basis: '無塩、骨を除いた生の切り身', aisle: '魚', pack: 160, location: '冷蔵' },
  mackerel: { name: 'さば水煮缶', code: '10164', basis: '水煮の固形部の目安', aisle: '缶詰', pack: 140, location: '常温' },
  yellowtail: { name: 'ぶり', code: '10241', basis: '骨を除いた生の切り身', aisle: '魚', pack: 160, location: '冷蔵' },
  beef: { name: '牛もも赤身', code: '11077', basis: '輸入牛もも赤肉の生重量', aisle: '肉', pack: 200, location: '冷蔵' },
  pork: { name: '豚ロース', code: '11123', basis: '脂身つきの生重量', aisle: '肉', pack: 200, location: '冷蔵' },
  chickenBreast: { name: '鶏むね肉（皮なし）', code: '11220', basis: '若鶏、皮を除いた生重量', aisle: '肉', pack: 250, location: '冷蔵' },
  chickenThigh: { name: '鶏もも肉', code: '11221', basis: '若鶏、皮つき骨なしの生重量', aisle: '肉', pack: 250, location: '冷蔵' },
  groundPork: { name: '豚ひき肉', code: '11163', basis: '生のひき肉の正味重量', aisle: '肉', pack: 200, location: '冷蔵' },
  beanSprouts: { name: '緑豆もやし', code: '06291', basis: '生の可食部（大豆もやしとは別）', aisle: '野菜・果物', pack: 200, location: '冷蔵' },
  enoki: { name: 'えのきたけ', code: '08001', basis: '石づきを除いた生の可食部', aisle: '野菜・果物', pack: 85, location: '冷蔵' },
  egg: { name: '鶏卵', code: '12004', basis: '殻を除いた全卵の生重量', aisle: '卵', pack: 300, location: '冷蔵' },
  canola: { name: 'なたね油', code: '14008', basis: '製品', aisle: '調味料', pack: 400, location: '常温' },
  sesameOil: { name: 'ごま油', code: '14002', basis: '製品', aisle: '調味料', pack: 150, location: '常温' },
  mirin: { name: '本みりん', code: '16025', basis: '製品、加熱前', aisle: '調味料', pack: 300, location: '常温' },
  vinegar: { name: '穀物酢', code: '17015', basis: '製品', aisle: '調味料', pack: 300, location: '常温' },
  miso: { name: '米みそ（淡色辛みそ）', code: '17045', basis: 'だしなしの製品', aisle: '調味料', pack: 300, location: '冷蔵' },
} as const satisfies Record<string, Food>
export type FoodId = keyof typeof foods
export function foodIds() {
  // Object.keys erases literal keys even for a fixed, local catalog.
  return Object.keys(foods) as FoodId[]
}

export const allergenFoods = {
  大豆: ['tofu', 'firmTofu', 'aburaage', 'natto', 'soy', 'miso'],
  小麦: ['soy', 'oats', 'bread', 'udon', 'vinegar', 'pasta'],
  乳: ['yogurt', 'bread', 'milk'],
  卵: ['egg', 'bread'],
  魚: ['tuna', 'salmon', 'mackerel', 'yellowtail'],
  さけ: ['salmon'],
  さば: ['mackerel'],
  ごま: ['sesame', 'sesameOil'],
  鶏肉: ['chickenBreast', 'chickenThigh'],
  豚肉: ['pork', 'groundPork'],
  牛肉: ['beef'],
  バナナ: ['banana'],
} as const satisfies Record<string, readonly FoodId[]>
export type Allergen = keyof typeof allergenFoods
export const allergens = Object.keys(allergenFoods) as Allergen[]

export const componentCategories = ['side', 'soup', 'staple'] as const
export type RecipeCategory = 'main' | typeof componentCategories[number]
export const categoryLabels = { main: '主菜', side: '副菜', soup: '汁物', staple: '主食' } as const
export const foodSafetyReference = 'https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/0000126584.html'
export const bentoSafetyReference = 'https://www.maff.go.jp/j/syouan/seisaku/foodpoisoning/lunchbox.html'

export interface Recipe {
  id: string
  name: string
  category?: RecipeCategory
  minutes: number
  tools: readonly Tool[]
  meals: readonly Meal[]
  grams: Partial<Record<FoodId, number>>
  description: string
  steps: readonly string[]
}

const initialRecipes: readonly Recipe[] = [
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

export const recipes = [...initialRecipes, ...householdRecipes]
const recipeIndex = new Map(recipes.map((recipe) => [recipe.id, recipe]))

export function findRecipe(id: string | null) {
  return id ? recipeIndex.get(id) : undefined
}

export function primaryRecipe(recipe: Recipe) {
  return !recipe.category || recipe.category === 'main'
}

export function menuParts(primary: Recipe, componentIds: readonly string[] = []) {
  return [primary, ...componentIds.flatMap((id) => {
    const recipe = findRecipe(id)
    return recipe ? [recipe] : []
  })]
}

export function combineMenu(primary: Recipe, componentIds: readonly string[] = []): Recipe {
  if (!componentIds.length) return primary
  const parts = menuParts(primary, componentIds)
  const grams: Recipe['grams'] = {}
  for (const dish of parts) {
    for (const food of foodIds()) {
      const amount = dish.grams[food]
      if (amount) grams[food] = (grams[food] ?? 0) + amount
    }
  }
  return {
    ...primary, grams,
    minutes: parts.reduce((total, dish) => total + dish.minutes, 0),
    tools: [...new Set(parts.flatMap((dish) => dish.tools))],
    meals: meals.filter((meal) => parts.every((dish) => dish.meals.includes(meal))),
  }
}

export function safetyNotes(recipe: Recipe) {
  const ingredients = recipe.grams
  const notes = [
    '使う食品の期限・保存状態・原材料表示を確認し、調理後は早めに食べる。残す場合は浅い容器に小分けして速やかに冷蔵し、再加熱時は中心まで十分に加熱する。',
  ]
  if (['chickenBreast', 'chickenThigh', 'pork', 'groundPork', 'beef', 'salmon', 'yellowtail'].some((id) => ingredients[id as FoodId])) {
    notes.unshift('生の肉や魚に触れた手・器具は洗い、食べる直前の食材と分ける。中心部75℃で1分間以上を目安に十分に加熱する。')
  }
  if (ingredients.egg) notes.unshift('卵は調理の直前に割り、白身と黄身を中心まで十分に固める。')
  if (recipe.meals.includes('bento')) notes.push('弁当は十分に冷ましてから詰め、保冷して早めに食べる。')
  return notes
}
