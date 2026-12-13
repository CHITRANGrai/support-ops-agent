import { useEffect, useMemo, useState } from 'react'

type Similar = { id: string; text: string; resolution: string; overlap: number }
type Trace = {
  id: string
  ticket: string
  path: string[]
  intent: string
  scores: Record<string, number>
  handoff: boolean
  similar: Similar | null
  draft: string
  model: string
  checks: Record<string, boolean>
  passed: boolean
}
type Rules = { keywords: Record<string, string[]>; next_step: Record<string, string> }
type Ticket = { id: string; intent: string; text: string; resolution: string }

const label = (value: string) => value.replaceAll('_', ' ')

function classify(text: string, rules: Rules) {
  const scores: Record<string, number> = {}
  for (const [intent, phrases] of Object.entries(rules.keywords)) {
    scores[intent] = phrases.filter((phrase) => {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return new RegExp(`\\b${escaped}\\b`, 'i').test(text)
    }).length
  }
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1])
  const [top, second] = ranked
  const handoff = !top || top[1] === 0 || second?.[1] === top[1]
  return { scores, intent: handoff ? 'unclear' : top[0], handoff }
}

const HANDOFF = 'This ticket matches more than one intent, or none. Escalate it with the original text. Do not guess a fix.'

function retrieve(text: string, intent: string, tickets: Ticket[]): Similar | null {
  if (intent === 'unclear') return null
  const mine = new Set(text.toLowerCase().match(/[a-z0-9']+/g) ?? [])
  const needle = text.trim().toLowerCase()
  let best: Similar | null = null
  for (const ticket of tickets) {
    if (ticket.intent !== intent || !ticket.resolution || ticket.text.trim().toLowerCase() === needle) continue
    const theirs = new Set(ticket.text.toLowerCase().match(/[a-z0-9']+/g) ?? [])
    let overlap = 0
    for (const word of theirs) if (mine.has(word)) overlap += 1
    if (overlap > (best?.overlap ?? 0)) best = { id: ticket.id, text: ticket.text, resolution: ticket.resolution, overlap }
  }
  return best
}

function marked(text: string, rules: Rules) {
  const phrases = Object.values(rules.keywords).flat().sort((a, b) => b.length - a.length)
  const pattern = phrases.map((phrase) => phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  if (!pattern || !text) return [{ text, hit: false }]
  const parts: { text: string; hit: boolean }[] = []
  let last = 0
  for (const match of text.matchAll(new RegExp(`\\b(?:${pattern})\\b`, 'ig'))) {
    const start = match.index ?? 0
    if (start > last) parts.push({ text: text.slice(last, start), hit: false })
    parts.push({ text: match[0], hit: true })
    last = start + match[0].length
  }
  if (last < text.length) parts.push({ text: text.slice(last), hit: false })
  return parts.length ? parts : [{ text, hit: false }]
}

export default function App() {
  const [rules, setRules] = useState<Rules | null>(null)
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [traces, setTraces] = useState<Trace[]>([])
  const [text, setText] = useState('')
  const [filter, setFilter] = useState('all')

  useEffect(() => {
    Promise.all([
      fetch('/rules.json').then((response) => response.json()),
      fetch('/tickets.json').then((response) => response.json()),
      fetch('/traces.json').then((response) => response.json()),
    ]).then(([loadedRules, loadedTickets, loadedTraces]: [Rules, Ticket[], Trace[]]) => {
      setRules(loadedRules)
      setTickets(loadedTickets)
      setTraces(loadedTraces)
      setText(loadedTraces[0]?.ticket ?? '')
    }).catch(() => setRules(null))
  }, [])

  const live = useMemo(() => {
    if (!rules) return null
    const decision = classify(text, rules)
    const similar = retrieve(text, decision.intent, tickets)
    const recorded = traces.find((row) => row.ticket === text) ?? null
    const path = recorded?.path ?? (
      decision.handoff ? ['classify', 'handoff'] : similar ? ['classify', 'retrieve', 'draft', 'check'] : ['classify', 'retrieve', 'handoff']
    )
    return { ...decision, similar, recorded, path }
  }, [rules, text, tickets, traces])

  const samples = traces.filter((row) => {
    if (filter === 'handoff') return row.handoff
    if (filter === 'passed') return row.passed
    return true
  })
  const maxScore = Math.max(1, ...Object.values(live?.scores ?? { none: 1 }))

  if (!rules || !live) return <p className="lead">Loading the desk...</p>

  return (
    <>
      <header className="top">
        <strong>Support Ops Agent</strong>
        <span>Type a ticket. Classification and retrieval run on this page.</span>
      </header>
      <main className="layout">
        <section className="card">
          <h1>Try a ticket</h1>
          <p className="lead">Highlighted words are the ones the keyword rules count. A tie, or no hit, hands the ticket off.</p>
          <div className="filters">
            {['all', 'passed', 'handoff'].map((name) => (
              <button key={name} className={filter === name ? 'on' : ''} onClick={() => setFilter(name)} type="button">
                {name}
              </button>
            ))}
          </div>
          <textarea value={text} onChange={(event) => setText(event.target.value)} aria-label="Ticket text" />
          <p className="marked">
            {marked(text, rules).map((part, index) => part.hit ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>)}
          </p>
          <div className="samples">
            {samples.map((row) => (
              <button key={row.id} className={row.ticket === text ? 'on' : ''} type="button" onClick={() => setText(row.ticket)}>
                {row.id}
              </button>
            ))}
          </div>
        </section>
        <section className="card">
          <div className="steps">
            {live.path.map((step) => <span key={step} className="on">{label(step)}</span>)}
          </div>
          <h2>Classify</h2>
          <div className="bars">
            {Object.entries(live.scores).map(([intent, score]) => (
              <div className="bar" key={intent}>
                <span>{label(intent)}</span>
                <div className="track"><span style={{ width: `${(score / maxScore) * 100}%` }} /></div>
                <b>{score}</b>
              </div>
            ))}
          </div>
          <p className="intent">
            {live.handoff ? 'Unclear. Hand off.' : live.similar ? label(live.intent) : `${label(live.intent)}. No similar case, so hand off.`}
          </p>
          <h2>Retrieve</h2>
          {live.similar ? (
            <p>{live.similar.id} shares {live.similar.overlap} words. {live.similar.resolution}</p>
          ) : (
            <p>No similar case with the same intent. The graph does not invent one.</p>
          )}
          <h2>Draft{live.recorded?.model ? ` · ${live.recorded.model}` : ''}</h2>
          {live.recorded && !live.recorded.handoff ? (
            <>
              <pre>{live.recorded.draft}</pre>
              <ul>
                {Object.entries(live.recorded.checks).map(([name, ok]) => (
                  <li key={name} className={ok ? 'ok' : 'bad'}>{ok ? 'Pass' : 'Fail'} · {label(name)}</li>
                ))}
              </ul>
            </>
          ) : live.handoff || !live.similar ? (
            <pre>{live.recorded?.draft || HANDOFF}</pre>
          ) : (
            <p className="muted">
              This wording is not one of the 26 recorded tickets, so there is no hosted draft for it.
              The next step on file for {label(live.intent)} is: {rules.next_step[live.intent]}
            </p>
          )}
        </section>
      </main>
    </>
  )
}
