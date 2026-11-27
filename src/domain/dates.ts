export function todayJst() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format()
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
