# Deep research

This folder is the TypeScript port of `../deep_research`. A planner agent writes search queries. A search agent runs those queries in parallel. A writer agent turns the summaries into a markdown report. An email agent sends the report.

Effect owns configuration, errors, parallel searches, and the status stream. The OpenAI Agents SDK owns each model call, web search, and the trace.

## Research run

Effect calls the agents in this order. The Agents SDK runs each one.

```mermaid
flowchart TD
  query["Query"] --> planner["Planner agent"]
  planner --> plan["WebSearchPlan"]
  plan --> searches["Search agents, one per search, in parallel"]
  searches --> summaries["Summaries"]
  summaries --> writer["Writer agent"]
  writer --> report["ReportData"]
  report -- "USE_EMAIL=true" --> email["Email agent"]
  email --> smtp["SMTP message to EMAIL_ADDRESS"]
  report --> printed["markdown_report printed in the terminal"]
```

The planner returns at least one search. Each search agent uses hosted web search and returns a short summary. The writer returns `short_summary`, `markdown_report`, and `follow_up_questions`. When `USE_EMAIL=true`, the email agent sends `markdown_report`.

## Tech stack

The project is an ECMAScript module. `package.json` sets `"type": "module"`.

| Piece | Choice | What it does here |
| --- | --- | --- |
| Runtime | Node.js 22 or later | Runs the program. `process.loadEnvFile()` reads `.env`. |
| Language | TypeScript 7 | Types the agents, schemas, and Effect workflow. `npm run check` runs `tsc --noEmit`. |
| Agent loop | `@openai/agents` 0.23 | Defines the four agents, calls `run()`, and records one OpenAI trace. |
| Web search | `webSearchTool()` from `@openai/agents` | Hosted OpenAI web search used by the search agent. |
| Workflow | Effect 4.2 | Loads config, runs searches with `Effect.all`, and streams status through a `Queue`. |
| Schemas | `effect/Schema` | Describes the search plan, the report, and the email tool arguments. |
| Mail | Nodemailer 10 | Sends the report over SMTP on port 587. |
| Runner | tsx 4 | Runs `src/main.ts` and `src/check.ts` without a separate build. |

`src/agentSchema.ts` turns each Effect schema into a Standard Schema with JSON Schema. The Agents SDK accepts that object as `outputType` or as tool `parameters`. This project does not use Zod.

## Run the project

Install Node.js 22 or later. Go to this folder and install the packages.

```bash
cd 2_openai/deep_research_ts
npm install
npm run web:install
```

Copy the environment template.

```bash
cp .env.example .env
```

Set `OPENAI_API_KEY` in `.env`. Email is off by default. To email each report, set `USE_EMAIL=true` and set `EMAIL_ADDRESS`, `EMAIL_SMTP_SERVER`, and `EMAIL_APP_PASSWORD`. The report is then sent to `EMAIL_ADDRESS` through SMTP on port 587.

`DEFAULT_MODEL_NAME` defaults to `gpt-5.4-mini`. `HOW_MANY_SEARCHES` defaults to `5` and must be a positive integer. The program reads `.env` from this folder when the file exists. Variables already set in the shell still apply.

Check the project without calling the API.

```bash
npm run check
```

A successful check prints `check ok`, then builds the web app.

Run a research question. Put the question after `--`.

```bash
npm start -- "Most popular AI agent frameworks in 2026"
```

The terminal prints a status line for each stage, then the report. The first status line contains a link to the OpenAI trace. When `USE_EMAIL=true`, the program also sends the report by email.

## Web UI

The web app and its API run as one Cloudflare Worker. The Worker serves the React build as static assets and handles `POST /api/research` in `web/worker/index.ts`. It runs the same `runResearch` stream as the terminal and writes one JSON event per line (NDJSON). `src/protocol.ts` defines the events, and both sides import it. The Worker never sends email.

```mermaid
flowchart LR
  ui["React app (static assets)"] -- "POST /api/research {query}" --> worker["web/worker/index.ts"]
  worker -- "runResearch stream" --> effect["Effect pipeline"]
  worker -- "NDJSON: Status, Report, Failed" --> ui
```

Local development reads `web/.dev.vars`, which links to this folder's `.env`. Start it from this folder.

```bash
npm run dev
```

Open http://localhost:5173. The Cloudflare Vite plugin runs the Worker in `workerd`, the same runtime as production. Type a question and press Enter. Each status line appears as it happens, then the report renders as markdown. Stop cancels the run and the agent calls in flight. A follow-up question starts a new run.

If `web/.dev.vars` is missing, for example after a fresh clone, link it again.

```bash
ln -s ../.env web/.dev.vars
```

The web app uses React 19, TypeScript, Tailwind CSS 4, and shadcn/ui (Radix, Nova preset). `react-markdown` with `remark-gfm` renders the report. `web/cloudflare.config.ts` configures the Worker for the `cf` CLI.

## Deploy to Cloudflare

Sign in once.

```bash
cd web && npx cf auth login && cd ..
```

Deploy from this folder.

```bash
npm run deploy
```

The deploy typechecks, builds, and uploads the Worker. It also uploads `OPENAI_API_KEY` from `web/.dev.vars` as a Worker secret. It uploads no other key from that file. `DEFAULT_MODEL_NAME` and `HOW_MANY_SEARCHES` are set in `web/cloudflare.config.ts`. The app is served at `https://deep-research.<your-subdomain>.workers.dev`.

## Layout

| File | Role |
| --- | --- |
| `src/main.ts` | Loads `.env`, reads the question, and prints the stream. |
| `src/researchManager.ts` | Runs planner, searches, writer, and email in that order. |
| `src/agents/plannerAgent.ts` | Returns a `WebSearchPlan`. |
| `src/agents/searchAgent.ts` | Searches the web and returns a short summary. |
| `src/agents/writerAgent.ts` | Returns `short_summary`, `markdown_report`, and `follow_up_questions`. |
| `src/agents/emailAgent.ts` | Turns the report into a subject and an HTML body, then calls the send tool. |
| `src/schemas.ts` | Effect schemas for the plan, the report, and the email tool. |
| `src/agentSchema.ts` | Adapts an Effect schema to the Agents SDK. |
| `src/settings.ts` | Reads the model, the search count, and the SMTP settings. |
| `src/messenger.ts` | The `Messenger` service. It is `null` when email is off. |
| `src/smtp.ts` | Sends the report by SMTP. Node only. |
| `src/runAgent.ts` | Wraps `run()` in an Effect and keeps the trace. |
| `src/check.ts` | Checks schemas, settings, the status stream, and trace context. |
| `src/protocol.ts` | Event types shared by the Worker and the web app. |
| `web/worker/index.ts` | Cloudflare Worker: streams research events as NDJSON. |
| `web/cloudflare.config.ts` | Worker name, runtime flags, assets routing, variables, and the required secret. |
| `web/src/lib/research.ts` | Posts the query and yields one event per NDJSON line. |
| `web/src/hooks/use-research.ts` | Reducer for the run: idle, running, done, failed, or stopped. |
| `web/src/App.tsx` | The page: question box, status list, report, follow-up questions. |
