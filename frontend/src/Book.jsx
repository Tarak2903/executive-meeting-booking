import { useState } from 'react'
import { DateTime } from 'luxon'
import { ApiError, createBooking, errorText, getDates, getSlots, searchExecutives, tz } from './api'

const DURATIONS = [30, 60]
const STEPS = [['topic', 'Topic'], ['executives', 'Executive'], ['date', 'Date'], ['time', 'Time']]

export function Book() {
  const [step, setStep] = useState('topic')
  const [topic, setTopic] = useState(''); const [duration, setDuration] = useState(30); const [notes, setNotes] = useState('')
  const [res, setRes] = useState(null)
  const [exec, setExec] = useState(null)
  const [dates, setDates] = useState(null)
  const [date, setDate] = useState(null)
  const [slots, setSlots] = useState(null)
  const [pick, setPick] = useState(null)
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [msg, setMsg] = useState('')
  const [done, setDone] = useState(null)

  const run = async (fn) => { setErr(''); setBusy(true); try { await fn() } catch (e) { setErr(errorText(e)) } finally { setBusy(false) } }

  const find = () => run(async () => { setRes(await searchExecutives(topic.trim())); setStep('executives') })
  const choose = (x) => run(async () => {
    const d = await getDates(x.id, duration)
    setExec(x); setDates(d); setDate(null); setSlots(null); setPick(null); setMsg(''); setStep('date')
  })
  const chooseDate = (d) => run(async () => {
    setSlots(await getSlots(exec.id, d, duration)); setDate(d); setPick(null); setStep('time')
  })
  const reloadSlots = async () => { // after a 409: refresh slots, and dates in case the day is now full
    try { const [s, d] = await Promise.all([getSlots(exec.id, date, duration), getDates(exec.id, duration)]); setSlots(s); setDates(d) } catch (e) { setErr(errorText(e)) }
  }
  const confirm = () => run(async () => {
    if (!pick || !exec) return
    try {
      setDone(await createBooking({ executiveId: exec.id, start: pick.startUtc, durationMinutes: duration, topic: topic.trim(), notes: notes.trim() || undefined }))
    } catch (e) {
      if (e instanceof ApiError && e.code === 'slot_taken') { setMsg('That time was just taken. Here are the latest times.'); setPick(null); await reloadSlots() }
      else if (e instanceof ApiError && e.code === 'executive_not_found') { setStep('topic'); throw e }
      else throw e
    }
  })

  if (done) return <div className="card"><h2>Booked ✓</h2>
    <p>Booked on <b>{done.executiveName}</b>'s calendar.</p>
    <p><b>{done.topic}</b><br />{DateTime.fromISO(done.startUtc).setZone(tz).toFormat('ccc d LLL yyyy, h:mm a')} ({tz}) · {duration} min</p></div>

  const fmtTime = (iso, zone) => DateTime.fromISO(iso, { setZone: true }).setZone(zone).toFormat('h:mm a')

  return <div className="card">
    <div className="steps">{STEPS.map(([key, label], i) => <span key={key} className={key === step ? 'on' : ''}>{i + 1}. {label}</span>)}</div>
    {err && <p className="error">{err}</p>}
    {step === 'topic' && <>
      <h2>What is the meeting about?</h2>
      <input className="full" value={topic} maxLength={500} placeholder="e.g. stop phishing emails reaching staff" onChange={e => setTopic(e.target.value)} />
      <textarea className="full" value={notes} maxLength={2000} placeholder="Notes (optional)" onChange={e => setNotes(e.target.value)} />
      <div>Duration: {DURATIONS.map(d => <button key={d} className={'btn' + (duration === d ? ' primary' : '')} onClick={() => setDuration(d)}>{d} min</button>)}</div>
      <button className="btn primary" disabled={busy || topic.trim().length < 2} onClick={find}>{busy ? 'Searching…' : 'Find the right person'}</button>
      {busy && <p className="muted">Matching your topic to the right executive, this can take up to 10 seconds…</p>}</>}
    {step === 'executives' && res && <>
      {!res.matched && res.message && <p><b>{res.message}</b></p>}
      <h2>{res.matched ? 'Best matches' : 'All executives'}</h2>
      {res.executives.map(x => <div className="row" key={x.id}>
        <div><b>{x.name}</b>, {x.title}<br /><small>{x.bio}</small>
          {res.matched && x.reason && <div><small><b>Why this executive:</b> {x.reason}</small></div>}</div>
        <button className="btn primary" disabled={busy} onClick={() => choose(x)}>Choose</button></div>)}
      <button className="btn" onClick={() => setStep('topic')}>Back</button></>}
    {step === 'date' && exec && dates && <>
      <h2>Pick a date with {exec.name} <small>(their timezone: {dates.timezone})</small></h2>
      {msg && <p className="error">{msg}</p>}
      {dates.dates.length === 0 ? <p className="muted">No free dates in the next 30 days.</p>
        : <div>{dates.dates.map(d => <button key={d} className="btn" disabled={busy} onClick={() => chooseDate(d)}>{DateTime.fromISO(d).toFormat('ccc d LLL')}</button>)}</div>}
      <button className="btn" onClick={() => setStep('executives')}>Back</button></>}
    {step === 'time' && exec && slots && date && <>
      <h2>{DateTime.fromISO(date).toFormat('cccc d LLL')} with {exec.name} <small>(times in {exec.name}'s timezone: {slots.timezone})</small></h2>
      {msg && <p className="error">{msg}</p>}
      {slots.slots.length === 0 ? <p className="muted">No free times left on this day.</p>
        : <div>{slots.slots.map(s => <button key={s.startUtc} className={'btn' + (pick?.startUtc === s.startUtc ? ' primary' : '')} onClick={() => { setPick(s); setMsg('') }}>{fmtTime(s.startLocal, slots.timezone)}</button>)}</div>}
      {pick && <p>Selected: <b>{fmtTime(pick.startLocal, slots.timezone)}</b> {slots.timezone} (your time: {DateTime.fromISO(pick.startUtc).setZone(tz).toFormat('h:mm a')} {tz}), {duration} min</p>}
      <button className="btn" onClick={() => { setStep('date'); setMsg('') }}>Back</button>
      <button className="btn primary" disabled={!pick || busy} onClick={confirm}>{busy ? 'Booking…' : 'Book meeting'}</button></>}
  </div>
}
