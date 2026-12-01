import { addDays } from './dates'

export const reminderTimes = ['07:00','08:00','09:00','12:00','17:00','18:00','19:00','20:00','21:00'] as const
export const reminderPeriods = [30,90] as const

function utcStamp(date: Date) {
  if (!Number.isFinite(date.getTime())) throw Error('日付が無効です。')
  return date.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z')
}

export function reminderCalendar(start: string, time: string, days: number, now: Date, id: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !reminderTimes.some(t=>t===time) || !reminderPeriods.some(n=>n===days) ||
      !/^[a-f0-9-]{36}$/i.test(id)) throw Error('通知設定を確認してください。')
  const first = new Date(start+'T'+time+':00+09:00')
  if (!Number.isFinite(first.getTime()) || new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(first)!==start ||
      first.getTime() <= now.getTime()) throw Error('未来の日時を選んでください。')
  // A single recurring event with a finite count. UTC keeps the Japanese clock time fixed.
  // No inventory, personal names, health data or authentication details are included.
  return [
    'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//MealLife//Daily Check//JA','CALSCALE:GREGORIAN',
    'BEGIN:VEVENT','UID:'+id+'@meallife.local','DTSTAMP:'+utcStamp(now),
    'DTSTART:'+utcStamp(first),'DTEND:'+utcStamp(new Date(first.getTime()+5*60*1000)),
    'RRULE:FREQ=DAILY;COUNT='+days,'SUMMARY:MealLife 確認',
    'DESCRIPTION:MealLifeを開いて今日の確認事項を見る。',
    'TRANSP:TRANSPARENT','BEGIN:VALARM','TRIGGER:PT0S','ACTION:DISPLAY',
    'DESCRIPTION:MealLife 確認','END:VALARM','END:VEVENT','END:VCALENDAR','',
  ].join('\r\n')
}

export function firstReminderDate(today: string, time: string, now: Date) {
  const at = new Date(today+'T'+time+':00+09:00')
  return at.getTime()>now.getTime()?today:addDays(today,1)
}
