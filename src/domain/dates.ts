export function todayJst(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(now)
}

export function addDays(date: string, delta: number) {
  const at = new Date(date + 'T00:00:00Z')
  at.setUTCDate(at.getUTCDate() + delta)
  return at.toISOString().slice(0, 10)
}

export function weekStarting(date: string) {
  const day = new Date(date + 'T00:00:00Z').getUTCDay()
  return addDays(date, -((day + 6) % 7))
}

export function weekDates(start: string) {
  return Array.from({ length: 7 }, (_, index) => addDays(start, index))
}

export function formatDay(date: string, withWeekday = false) {
  const options: Intl.DateTimeFormatOptions = { timeZone: 'UTC', month: 'long', day: 'numeric' }
  if (withWeekday) options.weekday = 'short'
  return new Intl.DateTimeFormat('ja-JP', options).format(new Date(date + 'T00:00:00Z'))
}

// Short-lived index: preserve input order and duplicates within each date.
export function groupByDate<T extends {date:string}>(rows: readonly T[]) {
  const groups = new Map<string,T[]>()
  for (const row of rows) {
    const group = groups.get(row.date)
    if (group) group.push(row)
    else groups.set(row.date, [row])
  }
  return groups
}
