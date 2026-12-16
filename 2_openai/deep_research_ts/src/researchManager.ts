import { Cause, Effect, Queue, Stream } from "effect"
import type { TraceContextSnapshot } from "@openai/agents"
import { makeEmailAgent } from "./agents/emailAgent.js"
import { makePlannerAgent } from "./agents/plannerAgent.js"
import { makeSearchAgent } from "./agents/searchAgent.js"
import { makeWriterAgent } from "./agents/writerAgent.js"
import { AgentRunError, MissingOutput } from "./errors.js"
import { Messenger } from "./messenger.js"
import { runAgent } from "./runAgent.js"
import type { ResearchEvent } from "./protocol.js"
import type { WebSearchPlan } from "./schemas.js"
import { Settings } from "./settings.js"

export type ResearchUpdate = Exclude<ResearchEvent, { _tag: "Failed" }>

type ResearchError = AgentRunError | MissingOutput

const status = (message: string): ResearchUpdate => ({
  _tag: "Status",
  message,
})

export const runResearch = (
  query: string,
  trace: TraceContextSnapshot,
): Stream.Stream<ResearchUpdate, ResearchError, Settings | Messenger> =>
  Stream.unwrap(
    Effect.gen(function* () {
      const queue = yield* Queue.unbounded<
        ResearchUpdate,
        ResearchError | Cause.Done
      >()

      yield* pipeline(query, trace, queue).pipe(
        Effect.tapError((error) => Queue.fail(queue, error)),
        Effect.ignore,
        Effect.ensuring(Queue.end(queue)),
        Effect.forkScoped,
      )

      return Stream.fromQueue(queue)
    }),
  )

const pipeline = (
  query: string,
  trace: TraceContextSnapshot,
  queue: Queue.Queue<ResearchUpdate, ResearchError | Cause.Done>,
) =>
  Effect.gen(function* () {
    const settings = yield* Settings
    const messenger = yield* Messenger
    const offer = (message: string) => Queue.offer(queue, status(message))

    yield* offer(
      `Starting research. Trace: https://platform.openai.com/traces/trace?trace_id=${trace.trace.traceId}`,
    )

    const planner = makePlannerAgent(settings.model, settings.howManySearches)
    const plan = yield* runAgent(planner, `Query: ${query}`, trace)
    yield* offer(
      `Searches planned, starting ${plan.searches.length} searches...`,
    )

    const summaries = yield* performSearches(settings.model, plan, trace)
    yield* offer("Searches complete, writing report...")

    const writer = makeWriterAgent(settings.model)
    const report = yield* runAgent(
      writer,
      `Original query: ${query}\nSummarized search results: ${JSON.stringify(summaries)}`,
      trace,
    )
    if (messenger === null) {
      yield* offer("Report written, research complete")
    } else {
      yield* offer("Report written, sending email...")
      const emailAgent = makeEmailAgent(settings.model, messenger.deliver)
      yield* runAgent(emailAgent, report.markdown_report, trace)
      yield* offer("Email sent, research complete")
    }
    yield* Queue.offer(queue, { _tag: "Report", report })
  })

const performSearches = (
  model: string,
  plan: WebSearchPlan,
  trace: TraceContextSnapshot,
) => {
  const searchAgent = makeSearchAgent(model)
  return Effect.all(
    plan.searches.map((item) =>
      runAgent(
        searchAgent,
        `Search term: ${item.query}\nReason for searching: ${item.reason}`,
        trace,
      ),
    ),
    { concurrency: "unbounded" },
  )
}
