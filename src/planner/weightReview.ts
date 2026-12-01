import { preferenceEvidence } from './adaptivePreference'
import { cookingTimeEvidence } from './cookingTime'
import { scoreKeys, scoreWeights, comparisonTolerance } from './score'
import { simulateWeek } from './weeklyLearningComparison'
import type { State } from '../domain/state'

type Weights = Record<typeof scoreKeys[number],number>
type Metrics = ReturnType<typeof simulateWeek>
export const reviewProfiles = ['price','stock','time'] as const
export type ReviewProfile = typeof reviewProfiles[number]

export function reviewWeights(state:State, profile:ReviewProfile):Weights|null {
 const current={...scoreWeights,...state.settings.plannerWeights}
 // Small, reversible changes to soft priorities only; preserve total and nutrition.
 const donor=reviewProfiles.filter(key=>key!==profile).sort((a,b)=>current[b]-current[a])[0]!
 if(current[donor]<10||current[profile]===0||current[profile]>95)return null
 return {...current,[profile]:current[profile]+5,[donor]:current[donor]-5}
}

export function assessWeightTrial(base:Metrics,next:Metrics,profile:ReviewProfile){
 const reasons:string[]=[]
 const tol=comparisonTolerance
 if(base.filled===0||next.filled!==base.filled||next.unfilled!==base.unfilled)reasons.push('食事枠数が異なるか、比較対象がありません')
 if(base.cost===null||next.cost===null||base.unknownPrices||next.unknownPrices)reasons.push('購入価格が不足しています')
 else if(next.cost>base.cost+tol)reasons.push('推定購入費が増えます')
 if(base.stockCoverage===null||next.stockCoverage===null)reasons.push('在庫充足率を比較できません')
 else if(next.stockCoverage+tol<base.stockCoverage)reasons.push('在庫充足率が下がります')
 if(next.expiringRemaining>base.expiringRemaining+tol)reasons.push('期限内の残量が増えます')
 if(next.estimatedMinutes>base.estimatedMinutes)reasons.push('推定調理時間が増えます')
 if(next.minutes>base.minutes)reasons.push('レシピ記載時間が増えます')
 if(next.measuredMenuCount<base.measuredMenuCount)reasons.push('実績時間の比較対象が減ります')
 if(next.distinct<base.distinct)reasons.push('主料理の種類数が減ります')
 if(base.ratedCount!==base.filled||next.ratedCount!==next.filled||base.meanRating===null||next.meanRating===null)reasons.push('料理評価が不足しています')
 else if(next.meanRating+tol<base.meanRating)reasons.push('評価済み料理の平均評価が下がります')
 if(base.nutritionDeviation===null||next.nutritionDeviation===null||base.unknownMeasurements||next.unknownMeasurements||base.nutritionMeasurements!==next.nutritionMeasurements)reasons.push('栄養指標の比較に必要な記録が不足しています')
 else if(next.nutritionDeviation>base.nutritionDeviation+tol)reasons.push('週間栄養指標が悪化します')
 if(next.dailyExcess>base.dailyExcess+tol||Object.entries(next.dailyLimits).some(([key,value])=>value.excess>(base.dailyLimits[key]?.excess??0)+tol||value.missing>(base.dailyLimits[key]?.missing??0)))reasons.push('日別栄養上限の指標が悪化します')
 const improved=profile==='price'?base.cost!==null&&next.cost!==null&&next.cost<base.cost-1:
 profile==='stock'?next.expiringRemaining<base.expiringRemaining-tol||(base.stockCoverage!==null&&next.stockCoverage!==null&&next.stockCoverage>base.stockCoverage+tol):
 next.estimatedMinutes<base.estimatedMinutes
 if(!improved)reasons.push('重視する指標に明確な改善がありません')
 return {eligible:reasons.length===0,reasons}
}

export function weightReview(state:State,today:string,profile:ReviewProfile){
 const weights=reviewWeights(state,profile)
 const current={...scoreWeights,...state.settings.plannerWeights}
 const evidence=preferenceEvidence(state,today)
 const timed=cookingTimeEvidence(state,today).count
 const blockers:string[]=[]
 if(evidence.preparedCount<6||evidence.rated.length<3||timed<3)blockers.push('過去56日の調理6件、評価済み3種類、実績時間3件以上が必要です')
 if(!weights)blockers.push('現在の重みでは安全な5ポイント移動ができません')
 if(blockers.length||!weights)return {current,weights,blockers,trial:null}
 const baseline=simulateWeek(state,today)
 const candidate=simulateWeek({...state,settings:{...state.settings,plannerWeights:weights}},today)
 const assessment=assessWeightTrial(baseline,candidate,profile)
 return {current,weights,blockers,trial:{baseline,candidate,...assessment}}
}
