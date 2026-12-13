# Support Ops Agent

Live: https://support-ops-agent-two.vercel.app

A LangGraph workflow for a support ticket. It classifies the intent, retrieves a similar resolved ticket, fills a LangChain prompt with that resolution, and checks the draft before it would be sent.

When the intent is clear, the draft node calls a hosted chat model at `https://text.pollinations.ai/openai/v1/chat/completions`. The prompt tells that model to quote the retrieved resolution and the case id. If two intents tie, or none match, the graph stops at a handoff and does not call the model.

The tickets are synthetic practice cases.

## Graph

`classify` → `handoff` when the intent is unclear.

`classify` → `retrieve` → `draft` → `check` otherwise.

## Run

```bash
pip install -r requirements.txt
python -m agent.run
```

That writes `public/traces.json`. The site reads that file.

```bash
npm install
npm run dev
```

## Limits

Keyword counts are not a trained model. A paraphrase with none of the listed words is handed off. The check only passes when the draft quotes the recorded resolution and cites the case id.
