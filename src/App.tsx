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

const CHECKS = [
  'cites_the_similar_case',
  'uses_the_recorded_resolution',
  'includes_a_next_step',
  'stays_under_600_characters',
]
const INTENTS = ['access', 'billing', 'outage', 'how_to', 'unclear']
const HANDOFF = 'This ticket matches more than one intent, or none. Escalate it with the original text. Do not guess a fix.'

const label = (value: string) => value.replaceAll('_', ' ')

function matches(row: Trace, filter: string) {
  if (filter === 'all') return true
  if (filter === 'passed') return !row.handoff
  if (filter === 'handoff') return row.handoff
  return row.intent === filter
}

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

function keywordIntent(phrase: string, rules: Rules) {
  const found = Object.entries(rules.keywords).find(([, phrases]) =>
    phrases.some((item) => item.toLowerCase() === phrase.toLowerCase()),
  )
  return found?.[0] ?? null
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

function Donut({
  drafted,
  handed,
  active,
  grow,
  onPick,
  onHover,
}: {
  drafted: number
  handed: number
  active: string | null
  grow: boolean
  onPick: (id: string) => void
  onHover: (tip: string | null) => void
}) {
  const total = drafted + handed || 1
  const radius = 46
  const circumference = 2 * Math.PI * radius
  const parts = [
    { id: 'passed', label: 'Draft written', value: drafted, color: '#b4532a' },
    { id: 'handoff', label: 'Stopped at handoff', value: handed, color: '#9d1c1c' },
  ]
  let cursor = 0
  const center = active === 'passed' ? drafted : active === 'handoff' ? handed : drafted + handed
  const centerLabel = active === 'passed' ? 'drafts' : active === 'handoff' ? 'handoffs' : 'tickets'
  return (
    <svg viewBox="0 0 140 140" className="donut" role="img" aria-label={`${drafted} drafts and ${handed} handoffs`}>
      <circle cx="70" cy="70" r={radius} fill="none" stroke="#f0e6da" strokeWidth="16" />
      {parts.map((part) => {
        const full = (part.value / total) * circumference
        const length = grow ? Math.max(full - 3, 1) : 0
        const node = (
          <circle
            key={part.id}
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke={part.color}
            strokeWidth={active === part.id ? 20 : 16}
            strokeDasharray={`${length} ${circumference - length}`}
            strokeDashoffset={-cursor}
            transform="rotate(-90 70 70)"
            opacity={!active || active === part.id ? 1 : 0.35}
            className="slice"
            role="button"
            tabIndex={0}
            aria-label={`${part.label}, ${part.value}`}
            aria-pressed={active === part.id}
            onClick={() => onPick(part.id)}
            onMouseEnter={() => onHover(`${part.label}: ${part.value} of ${drafted + handed}`)}
            onMouseLeave={() => onHover(null)}
            onFocus={() => onHover(`${part.label}: ${part.value} of ${drafted + handed}`)}
            onBlur={() => onHover(null)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                onPick(part.id)
              }
            }}
          />
        )
        cursor += full
        return node
      })}
      <text x="70" y="66" textAnchor="middle" className="donut-num">{center}</text>
      <text x="70" y="84" textAnchor="middle" className="donut-cap">{centerLabel}</text>
    </svg>
  )
}

export default function App() {
  const [rules, setRules] = useState<Rules | null>(null)
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [traces, setTraces] = useState<Trace[]>([])
  const [text, setText] = useState('')
  const [filter, setFilter] = useState('all')
  const [spotlight, setSpotlight] = useState<string | null>(null)
  const [hoverTip, setHoverTip] = useState<string | null>(null)
  const [grow, setGrow] = useState(false)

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

  useEffect(() => {
    const frame = requestAnimationFrame(() => setGrow(true))
    return () => cancelAnimationFrame(frame)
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

  const outcome = useMemo(() => {
    const drafted = traces.filter((row) => !row.handoff).length
    return { drafted, handed: traces.length - drafted, passed: traces.filter((row) => row.passed).length }
  }, [traces])

  const byIntent = useMemo(() => INTENTS.map((intent) => ({
    intent,
    drafted: traces.filter((row) => row.intent === intent && !row.handoff).length,
    handed: traces.filter((row) => row.intent === intent && row.handoff).length,
  })).filter((row) => row.drafted + row.handed > 0), [traces])

  const checkStats = useMemo(() => {
    const drafted = traces.filter((row) => !row.handoff)
    return CHECKS.map((name) => ({
      name,
      passed: drafted.filter((row) => row.checks[name]).length,
      total: drafted.length,
    }))
  }, [traces])

  const samples = traces.filter((row) => matches(row, filter))
  const maxScore = Math.max(1, ...Object.values(live?.scores ?? { none: 1 }))
  const intentMax = Math.max(1, ...byIntent.map((row) => row.drafted + row.handed))
  const selectedIntent = byIntent.find((row) => row.intent === filter)

  function pick(next: string) {
    setFilter(next)
    const pool = traces.filter((row) => matches(row, next))
    if (pool.length && !pool.some((row) => row.ticket === text)) setText(pool[0].ticket)
  }

  function step(direction: number) {
    if (!samples.length) return
    const index = samples.findIndex((row) => row.ticket === text)
    const next = samples[(index + direction + samples.length) % samples.length]
    setText(next.ticket)
  }

  function randomTicket() {
    const pool = samples.length ? samples : traces
    const pickFrom = pool[Math.floor(Math.random() * pool.length)]
    if (pickFrom) setText(pickFrom.ticket)
  }

  const caption = hoverTip ?? (
    filter === 'passed'
      ? `${outcome.drafted} tickets received a hosted draft. ${outcome.passed} of them passed every check.`
      : filter === 'handoff'
        ? `${outcome.handed} tickets stopped at handoff. The hosted model was not asked to write.`
        : selectedIntent
          ? `${label(selectedIntent.intent)}: ${selectedIntent.drafted} drafts, ${selectedIntent.handed} handoff.`
          : `${traces.length} synthetic tickets. ${outcome.drafted} got a hosted draft. ${outcome.handed} stopped at handoff.`
  )

  if (!rules || !live) return <p className="lead">Loading the desk...</p>

  return (
    <>
      <header className="top">
        <strong>Support Ops Agent</strong>
        <span>Click a chart to open that slice, or type a ticket and watch the scores move.</span>
      </header>
      <main className="layout">
        <section className="card span">
          <h2>Recorded run</h2>
          <p className="tip">{caption}</p>
          <div className="stats">
            <button type="button" className={filter === 'all' ? 'on' : ''} aria-pressed={filter === 'all'} onClick={() => pick('all')}>
              <b>{traces.length}</b>
              <span>tickets run</span>
            </button>
            <button type="button" className={filter === 'passed' ? 'on' : ''} aria-pressed={filter === 'passed'} onClick={() => pick('passed')}>
              <b>{outcome.drafted}</b>
              <span>drafts written</span>
            </button>
            <button type="button" className={filter === 'handoff' ? 'on' : ''} aria-pressed={filter === 'handoff'} onClick={() => pick('handoff')}>
              <b>{outcome.handed}</b>
              <span>stopped at handoff</span>
            </button>
            <div className="stat">
              <b>{outcome.passed}/{outcome.drafted || 0}</b>
              <span>drafts passed every check</span>
            </div>
          </div>
          <div className="charts">
            <div className="chart-block">
              <h3>Where they stopped</h3>
              <Donut
                drafted={outcome.drafted}
                handed={outcome.handed}
                active={filter === 'passed' || filter === 'handoff' ? filter : null}
                grow={grow}
                onPick={pick}
                onHover={setHoverTip}
              />
              <div className="legend">
                <span><i style={{ background: '#b4532a' }} />Draft written</span>
                <span><i style={{ background: '#9d1c1c' }} />Handoff</span>
              </div>
            </div>
            <div className="chart-block">
              <h3>Intent mix</h3>
              <div className="stack">
                {byIntent.map((row) => (
                  <button
                    key={row.intent}
                    type="button"
                    className={filter === row.intent ? 'on' : ''}
                    aria-pressed={filter === row.intent}
                    onClick={() => pick(filter === row.intent ? 'all' : row.intent)}
                    onMouseEnter={() => setHoverTip(`${label(row.intent)}: ${row.drafted} drafts, ${row.handed} handoff`)}
                    onMouseLeave={() => setHoverTip(null)}
                    onFocus={() => setHoverTip(`${label(row.intent)}: ${row.drafted} drafts, ${row.handed} handoff`)}
                    onBlur={() => setHoverTip(null)}
                  >
                    <span>{label(row.intent)}</span>
                    <span className="stack-track">
                      <span className="draft" style={{ width: grow ? `${(row.drafted / intentMax) * 100}%` : 0 }} />
                      <span className="stop" style={{ width: grow ? `${(row.handed / intentMax) * 100}%` : 0 }} />
                    </span>
                    <b>{row.drafted + row.handed}</b>
                  </button>
                ))}
              </div>
              <div className="legend">
                <span><i style={{ background: '#b4532a' }} />Draft written</span>
                <span><i style={{ background: '#9d1c1c' }} />Handoff</span>
              </div>
            </div>
            <div className="chart-block">
              <h3>Checks on the drafts</h3>
              <div className="check-chart">
                {checkStats.map((row) => (
                  <div
                    key={row.name}
                    onMouseEnter={() => setHoverTip(`${label(row.name)}: ${row.passed} of ${row.total} drafts`)}
                    onMouseLeave={() => setHoverTip(null)}
                  >
                    <div className="check-top">
                      <span>{label(row.name)}</span>
                      <b>{row.passed}/{row.total}</b>
                    </div>
                    <div className="track">
                      <span style={{ width: grow && row.total ? `${(row.passed / row.total) * 100}%` : 0 }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="card">
          <h1>Try a ticket</h1>
          <p className="lead">Highlighted words are the ones the keyword rules count. Click a highlight to light up that intent. A tie, or no hit, hands the ticket off.</p>
          <div className="filters">
            {([
              ['all', 'All'],
              ['passed', 'Drafted'],
              ['handoff', 'Handoff'],
            ] as const).map(([name, title]) => (
              <button key={name} className={filter === name ? 'on' : ''} aria-pressed={filter === name} onClick={() => pick(name)} type="button">
                {title}
              </button>
            ))}
            {selectedIntent && (
              <button className="on" type="button" onClick={() => pick('all')}>{label(selectedIntent.intent)} ×</button>
            )}
          </div>
          <div className="pager">
            <button type="button" onClick={() => step(-1)}>Previous</button>
            <button type="button" onClick={randomTicket}>Random ticket</button>
            <button type="button" onClick={() => step(1)}>Next</button>
            <span className="muted">{samples.length} in this view</span>
          </div>
          <textarea value={text} onChange={(event) => setText(event.target.value)} aria-label="Ticket text" />
          <div className="marked">
            {marked(text, rules).map((part, index) => part.hit ? (
              <button
                key={index}
                type="button"
                className="mark"
                onClick={() => {
                  const intent = keywordIntent(part.text, rules)
                  setSpotlight(intent)
                  if (intent) setHoverTip(`“${part.text}” counts toward ${label(intent)}.`)
                }}
              >
                {part.text}
              </button>
            ) : <span key={index}>{part.text}</span>)}
          </div>
          <div className="samples">
            {samples.map((row) => (
              <button key={row.id} className={row.ticket === text ? 'on' : ''} type="button" onClick={() => setText(row.ticket)} title={row.handoff ? 'Handoff' : 'Draft written'}>
                <span className={row.handoff ? 'dot stop' : 'dot'} />
                {row.id}
              </button>
            ))}
          </div>
        </section>
        <section className="card">
          <div className="steps">
            {live.path.map((stepName) => <span key={stepName} className="on">{label(stepName)}</span>)}
          </div>
          <h2>Classify</h2>
          <div className="bars">
            {Object.entries(live.scores).map(([intent, score]) => (
              <button
                className={spotlight === intent ? 'bar lit' : 'bar'}
                key={intent}
                type="button"
                aria-pressed={spotlight === intent}
                onClick={() => setSpotlight(spotlight === intent ? null : intent)}
              >
                <span>{label(intent)}</span>
                <div className="track"><span style={{ width: `${(score / maxScore) * 100}%` }} /></div>
                <b>{score}</b>
              </button>
            ))}
          </div>
          <p className="intent">
            {live.handoff ? 'Unclear. Hand off.' : live.similar ? label(live.intent) : `${label(live.intent)}. No similar case, so hand off.`}
          </p>
          {spotlight && <p className="muted">The lit bar is the intent those highlighted words belong to. It does not change the ticket.</p>}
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
              This wording is not one of the {traces.length} recorded tickets, so there is no hosted draft for it.
              The next step on file for {label(live.intent)} is: {rules.next_step[live.intent]}
            </p>
          )}
        </section>
      </main>
    </>
  )
}
