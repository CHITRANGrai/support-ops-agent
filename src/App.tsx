import { useEffect, useState } from 'react'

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

const label = (value: string) => value.replaceAll('_', ' ')

export default function App() {
  const [rows, setRows] = useState<Trace[]>([])
  const [current, setCurrent] = useState<Trace | null>(null)

  useEffect(() => {
    fetch('/traces.json')
      .then((response) => response.json())
      .then((data: Trace[]) => {
        setRows(data)
        setCurrent(data[0] ?? null)
      })
      .catch(() => setRows([]))
  }, [])

  return (
    <>
      <header className="top">
        <strong>Support Ops Agent</strong>
        <span>LangGraph classify, retrieve, draft, and check</span>
      </header>
      <main>
        <p className="lead">
          Each row is one run of the graph. A tie, or no matching intent, stops at a handoff. Otherwise a hosted model writes the reply and must quote the retrieved case.
        </p>
        <label>
          Ticket
          <select
            value={current?.id ?? ''}
            onChange={(event) => setCurrent(rows.find((row) => row.id === event.target.value) ?? null)}
          >
            {rows.map((row) => (
              <option key={row.id} value={row.id}>
                {row.id} · {row.ticket}
              </option>
            ))}
          </select>
        </label>
        {current && (
          <>
            <p className="path">{current.path.join(' → ')}</p>
            <section>
              <h2>Classify</h2>
              <p>{current.handoff ? 'Unclear. Hand off.' : label(current.intent)}</p>
              <p className="muted">
                {Object.entries(current.scores)
                  .map(([intent, score]) => `${label(intent)} ${score}`)
                  .join(' · ')}
              </p>
            </section>
            <section>
              <h2>Retrieve</h2>
              {current.similar ? (
                <p>
                  {current.similar.id}: {current.similar.resolution}
                </p>
              ) : (
                <p>No similar case. The graph does not invent one.</p>
              )}
            </section>
            <section>
              <h2>Draft and check{current.model ? ` · ${current.model}` : ''}</h2>
              <pre>{current.draft}</pre>
              {current.handoff ? (
                <p className="muted">Handoff. No check is run.</p>
              ) : (
                <ul>
                  {Object.entries(current.checks).map(([name, ok]) => (
                    <li key={name} className={ok ? 'ok' : 'bad'}>
                      {ok ? 'Pass' : 'Fail'} · {label(name)}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </>
  )
}
