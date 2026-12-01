import { describe, expect, it } from 'vitest'
import { firstReminderDate, reminderCalendar } from '../src/domain/reminderCalendar'

const id='11111111-1111-4111-8111-111111111111'
const now=new Date('2026-12-01T08:00:00Z')
describe('calendar reminders',()=>{
 it('creates a single recurring event with Japan-time start and a display alarm',()=>{
  const result=reminderCalendar('2026-12-01','18:00',30,now,id)
  expect(result).toContain('DTSTART:20261201T090000Z\r\n')
  expect(result).toContain('DTEND:20261201T090500Z\r\n')
  expect(result).toContain('RRULE:FREQ=DAILY;COUNT=30\r\n')
  expect(result).toContain('BEGIN:VALARM\r\nTRIGGER:PT0S\r\nACTION:DISPLAY\r\n')
  expect(result.match(/BEGIN:VEVENT/g)).toHaveLength(1)
  expect(result.endsWith('END:VCALENDAR\r\n')).toBe(true)
 })
 it('starts tomorrow when the selected time has already passed or is now',()=>{
  expect(firstReminderDate('2026-12-01','18:00',now)).toBe('2026-12-01')
  expect(firstReminderDate('2026-12-01','17:00',now)).toBe('2026-12-02')
  expect(firstReminderDate('2026-12-31','07:00',new Date('2026-12-31T09:00:00Z'))).toBe('2027-01-01')
  expect(reminderCalendar('2026-12-02','07:00',90,now,id)).toContain('DTSTART:20261201T220000Z')
 })
 it('rejects invalid dates, past starts, unsupported times, periods and unsafe IDs',()=>{
  for(const [date,time,days,uid] of [
   ['2026-02-30','18:00',30,id],
   ['2026-12-01','17:00',30,id],
   ['2026-12-02','25:00',30,id],
   ['2026-12-02','18:00',365,id],
   ['2026-12-02','18:00',30,'invalid\r\nSUMMARY:injected'],
  ] as const)expect(()=>reminderCalendar(date,time,days,now,uid)).toThrow()
 })
})
