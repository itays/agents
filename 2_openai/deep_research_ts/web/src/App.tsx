import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { ArrowUpRight, Check, CircleAlert, CircleStop, Loader2, Search } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { useResearch, type ResearchState } from "@/hooks/use-research"
import type { Report } from "@/lib/research"

const EXAMPLES = [
  "Most popular AI agent frameworks in 2026",
  "Most commercially successful agentic AI implementations in 2026",
  "Celebrities who don't like cheese",
]

export default function App() {
  const { state, start, stop } = useResearch()
  const [query, setQuery] = useState("")
  const running = state.phase === "running"

  const investigate = (text: string) => {
    const trimmed = text.trim()
    if (trimmed.length === 0) return
    setQuery(trimmed)
    void start(trimmed)
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (running) stop()
    else investigate(query)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !running) {
      event.preventDefault()
      investigate(query)
    }
  }

  return (
    <div className="min-h-svh bg-background text-foreground">
      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10 sm:py-16">
        <header className="flex flex-col gap-1">
          <h1 className="font-heading text-3xl font-semibold tracking-tight">Deep Research</h1>
          <p className="text-muted-foreground">
            Plans web searches, runs them in parallel, and writes a report.
          </p>
        </header>

        <form onSubmit={onSubmit} className="flex flex-col gap-3">
          <Textarea
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="What should I research?"
            disabled={running}
            className="min-h-24 resize-none text-base"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {EXAMPLES.map((example) => (
                <Badge key={example} variant="outline" asChild>
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setQuery(example)}
                    className="cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {example}
                  </button>
                </Badge>
              ))}
            </div>
            {running ? (
              <Button type="submit" variant="outline">
                <CircleStop /> Stop
              </Button>
            ) : (
              <Button type="submit" disabled={query.trim().length === 0}>
                <Search /> Investigate
              </Button>
            )}
          </div>
        </form>

        <Results state={state} onFollowUp={investigate} />
      </main>
    </div>
  )
}

function Results({
  state,
  onFollowUp,
}: {
  state: ResearchState
  onFollowUp: (question: string) => void
}) {
  if (state.phase === "idle") return null

  return (
    <div className="flex flex-col gap-6">
      <Progress statuses={state.statuses} running={state.phase === "running"} />

      {state.phase === "running" && <ReportSkeleton />}

      {state.phase === "failed" && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Research failed</AlertTitle>
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}

      {state.phase === "stopped" && (
        <p className="text-sm text-muted-foreground">Stopped. Agent calls in flight were cancelled.</p>
      )}

      {state.phase === "done" && <ReportView report={state.report} onFollowUp={onFollowUp} />}
    </div>
  )
}

function Progress({ statuses, running }: { statuses: ReadonlyArray<string>; running: boolean }) {
  return (
    <ol className="flex flex-col gap-2 text-sm">
      {statuses.map((message, index) => {
        const active = running && index === statuses.length - 1
        return (
          <li key={index} className="flex items-start gap-2">
            {active ? (
              <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" />
            ) : (
              <Check className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            )}
            <span className={active ? "text-foreground" : "text-muted-foreground"}>
              {linkify(message)}
            </span>
          </li>
        )
      })}
      {running && statuses.length === 0 && (
        <li className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Connecting…
        </li>
      )}
    </ol>
  )
}

// The first status line carries the OpenAI trace URL. Show it as a link instead of raw text.
function linkify(message: string): ReactNode {
  const match = message.match(/https?:\/\/\S+/)
  if (match?.index === undefined) return message
  return (
    <>
      {message.slice(0, match.index).replace(/Trace:\s*$/, "")}
      <a
        href={match[0]}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-0.5 underline underline-offset-4 hover:text-foreground"
      >
        View trace <ArrowUpRight className="size-3" />
      </a>
    </>
  )
}

function ReportSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-4 w-full" />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {[100, 92, 96, 80, 88].map((width) => (
          <Skeleton key={width} className="h-4" style={{ width: `${width}%` }} />
        ))}
      </CardContent>
    </Card>
  )
}

function ReportView({ report, onFollowUp }: { report: Report; onFollowUp: (q: string) => void }) {
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Summary</CardTitle>
          <CardDescription className="text-base">{report.short_summary}</CardDescription>
        </CardHeader>
        <CardContent>
          <article className="prose prose-neutral max-w-none dark:prose-invert prose-headings:font-heading prose-a:break-words">
            <Markdown remarkPlugins={[remarkGfm]}>{report.markdown_report}</Markdown>
          </article>
        </CardContent>
      </Card>

      {report.follow_up_questions.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium text-muted-foreground">Research further</h2>
          <div className="flex flex-col gap-2">
            {report.follow_up_questions.map((question) => (
              <Button
                key={question}
                variant="outline"
                onClick={() => onFollowUp(question)}
                className="h-auto justify-start whitespace-normal py-2 text-left"
              >
                <Search /> {question}
              </Button>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
