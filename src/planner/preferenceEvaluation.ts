import { learnedPreference, preferenceEvidence } from './adaptivePreference'
import type { State } from '../domain/state'

// Retrospective leave-one-recipe-out, not a time-ordered experiment.
// A held-out rating AND favorite flag are removed before inference.
export function evaluatePreference(state: State, today: string) {
  const evidence = preferenceEvidence(state, today)
  const rows = evidence.rated.flatMap(target => {
    const training = evidence.rated.filter(row => row.recipe.id !== target.recipe.id)
    const preferences = { ...state.recipePreferences }
    delete preferences[target.recipe.id]
    const masked: State = { ...state, recipePreferences: preferences,
      settings: { ...state.settings, adaptivePreference: true } }
    const prediction = learnedPreference(masked, target.recipe, { ...evidence, rated: training })
    if (training.length < 3 || prediction.matches < 2) return []
    // For a non-favorite, the original score is rating / 10.
    const predicted = prediction.value * 10
    const mean = training.reduce((sum,row)=>sum+row.rating,0) / training.length
    return [{ id: target.recipe.id, actual: target.rating, predicted, mean, matches: prediction.matches }]
  })
  const count = rows.length
  const mae = (estimate: (row: typeof rows[number])=>number) =>
    count ? rows.reduce((sum,row)=>sum+Math.abs(estimate(row)-row.actual),0)/count : null
  return {
    rated: evidence.rated.length, count, rows,
    neutralError: mae(()=>3), meanError: mae(row=>row.mean), learnedError: mae(row=>row.predicted),
    improved: rows.filter(row=>Math.abs(row.predicted-row.actual)+1e-8<Math.abs(3-row.actual)).length,
    worsened: rows.filter(row=>Math.abs(row.predicted-row.actual)>Math.abs(3-row.actual)+1e-8).length,
  }
}
