import type { State } from '../domain/state'
import type { Commit } from '../data/useHousehold'

export interface ScreenProps {
  state: State
  commit: Commit
  today: string
  week: string
}
