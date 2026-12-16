import { getCurrentTraceContext, getGlobalTraceProvider, setDefaultOpenAIKey, withTrace } from "@openai/agents"
import { Cause, ConfigProvider, Effect, Exit, Stream } from "effect"
import { AgentRunError, MissingOutput } from "../../src/errors.ts"
import { Messenger } from "../../src/messenger.ts"
import type { ResearchEvent } from "../../src/protocol.ts"
import { runResearch } from "../../src/researchManager.ts"
import { loadSettings, Settings } from "../../src/settings.ts"

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url)
    if (request.method === "POST" && pathname === "/api/research") {
      return handleResearch(request, env, ctx)
    }
    return new Response(null, { status: 404 })
  },
} satisfies ExportedHandler<Env>

const handleResearch = async (request: Request, env: Env, ctx: ExecutionContext) => {
  const query = await readQuery(request)
  if (query === undefined) {
    return new Response("Expected JSON body { query: string }", { status: 400 })
  }

  setDefaultOpenAIKey(env.OPENAI_API_KEY)
  const encoder = new TextEncoder()
  // Closing the tab or pressing Stop cancels the body, which interrupts the run and aborts agent calls.
  const disconnect = new AbortController()

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: ResearchEvent) => {
        if (!disconnect.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"))
      }

      const run = withTrace("Research trace", async (trace) => {
        const program = runResearch(query, getCurrentTraceContext() ?? { trace }).pipe(
          Stream.runForEach((update) => Effect.sync(() => send(update))),
          Effect.provideService(Messenger, null),
          Effect.provideServiceEffect(Settings, loadSettings),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(env)),
        )
        const exit = await Effect.runPromiseExit(program, { signal: disconnect.signal })
        if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
          console.error(Cause.pretty(exit.cause))
          send({ _tag: "Failed", message: describe(Cause.squash(exit.cause)) })
        }
      }).finally(() => {
        if (!disconnect.signal.aborted) controller.close()
      })

      // Workers have no background trace export loop, so flush the trace before the isolate stops.
      ctx.waitUntil(run.then(() => getGlobalTraceProvider().forceFlush()))
    },
    cancel() {
      disconnect.abort()
    },
  })

  return new Response(body, {
    headers: { "content-type": "application/x-ndjson", "cache-control": "no-cache" },
  })
}

const readQuery = async (request: Request): Promise<string | undefined> => {
  try {
    const parsed: unknown = await request.json()
    if (typeof parsed !== "object" || parsed === null || !("query" in parsed)) return undefined
    const query = typeof parsed.query === "string" ? parsed.query.trim() : ""
    return query.length > 0 ? query : undefined
  } catch {
    return undefined
  }
}

const describe = (error: unknown): string => {
  if (error instanceof AgentRunError) return `${error.agent} failed: ${messageOf(error.cause)}`
  if (error instanceof MissingOutput) return `${error.agent} returned no output`
  return messageOf(error)
}

const messageOf = (error: unknown): string =>
  error instanceof Error && error.message.length > 0 ? error.message : String(error)
