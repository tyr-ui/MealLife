import { useEffect, useReducer, useState } from 'react'
import { firstReminderDate, reminderCalendar, reminderPeriods, reminderTimes } from '../domain/reminderCalendar'
import { formatDay, todayJst } from '../domain/dates'

export function CalendarReminders(){
 const [time,setTime]=useState('18:00')
 const [days,setDays]=useState(30)
 const [message,setMessage]=useState('')
 const [busy,setBusy]=useState(false)
 const [open,setOpen]=useState(false)
 const [,refreshClock]=useReducer(n=>n+1,0)
 const first=firstReminderDate(todayJst(),time,new Date())
 useEffect(()=>{
  if(!open)return
  const boundary=new Date(first+'T'+time+':00+09:00').getTime()
  const timer=window.setTimeout(refreshClock,Math.max(1,boundary-Date.now()+1))
  function resume(){if(document.visibilityState==='visible')refreshClock()}
  document.addEventListener('visibilitychange',resume)
  return ()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',resume)}
 },[first,open,time])
 async function exportCalendar(share:boolean){
  if(busy)return
  setBusy(true);setMessage('')
  try{
   const now=new Date()
   const start=firstReminderDate(todayJst(),time,now)
   const content=reminderCalendar(start,time,days,now,crypto.randomUUID())
   const file=new File([content],'MealLife-reminder.ics',{type:'text/calendar;charset=utf-8'})
   if(share){
    if(!navigator.canShare?.({files:[file]})||!navigator.share)throw Error('共有に対応していません。ファイル保存または標準リマインダーをお試しください。')
    await navigator.share({files:[file]})
    setMessage('共有操作が完了しました。カレンダーへの登録・通知設定は別途確認してください。')
   }else{
    const url=URL.createObjectURL(file)
    const link=document.createElement('a');link.href=url;link.download=file.name
    document.body.append(link);link.click();link.remove()
    window.setTimeout(()=>URL.revokeObjectURL(url),30000)
    setMessage('ファイルの保存を開始しました。開始日：'+formatDay(start,true)+' '+time+'。カレンダーに登録できたか確認してください。')
   }
  }catch(error){
   if(error instanceof DOMException&&error.name==='AbortError')setMessage('共有を取り消しました。')
   else setMessage(error instanceof Error?error.message:'ファイルを作成できませんでした。')
  }finally{setBusy(false)}
 }
 return <details onToggle={event=>setOpen(event.currentTarget.open)}>
  <summary>iPhoneで定時リマインダーを受け取る</summary>
  <p>MealLifeを確認する時刻を登録します。食材や健康情報を含まない固定の通知です。最新の確認事項はアプリを開いて確認してください。</p>
  <label>通知時刻（日本時間）<select value={time} onChange={e=>setTime(e.currentTarget.value)} disabled={busy}>{reminderTimes.map(t=><option key={t}>{t}</option>)}</select></label>
  <label>期間<select value={days} onChange={e=>setDays(Number(e.currentTarget.value))} disabled={busy}>{reminderPeriods.map(n=><option key={n} value={n}>{n}日間</option>)}</select></label>
  <p>開始予定：{formatDay(first,true)} {time} ／ 毎日1回</p>
  <div className="button-row">
   <button type="button" disabled={busy} onClick={()=>void exportCalendar(false)}>カレンダーファイルを保存</button>
   {typeof navigator.share==='function'&&<button type="button" disabled={busy} onClick={()=>void exportCalendar(true)}>カレンダーファイルを共有</button>}
  </div>
  <p className="muted">ファイルを作るだけでは通知は登録されません。iPhoneのカレンダーで読み込み可能か確認し、予定の通知を有効にしてください。再登録すると重複する場合があるので旧予定を削除してください。端末やアカウントによってはファイルからの登録に対応しません。</p>
  <p>登録できない場合：iPhone標準の「リマインダー」で「MealLifeを確認」を作成し、時刻と毎日の繰り返しを設定してください。<a href="https://support.apple.com/ja-jp/102484" target="_blank" rel="noreferrer">Apple公式手順</a></p>
  {message&&<p role="status">{message}</p>}
 </details>
}
