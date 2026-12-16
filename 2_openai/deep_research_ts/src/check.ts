import assert from "node:assert/strict"
import { DeliveryError } from "./errors.js"
import { makeEmailAgent } from "./agents/emailAgent.js"
import { makePlannerAgent } from "./agents/plannerAgent.js"
import { makeSearchAgent } from "./agents/searchAgent.js"
import { makeWriterAgent } from "./agents/writerAgent.js"
import {
  getCurrentTrace,
  getCurrentTraceContext,
  withTrace,
  withTraceContext,
} from "@openai/agents"
import { Cause, ConfigProvider, Effect, Queue, Stream } from "effect"
import { OutboundMailParameters, WebSearchPlanOutput } from "./schemas.js"
import { loadSettings } from "./settings.js"

const jsonSchema = WebSearchPlanOutput["~standard"].jsonSchema.input({
  target: "draft-2020-12",
})
assert.equal(jsonSchema["type"], "object")
assert.doesNotMatch(JSON.stringify(jsonSchema), /prefixItems/)
assert.match(JSON.stringify(jsonSchema), /"minItems":1/)
assert.match(
  JSON.stringify(jsonSchema),
  /Your reasoning for why this search is important/,
)

const valid = WebSearchPlanOutput["~standard"].validate({
  searches: [{ reason: "Confirm the claim", query: "agent frameworks 2026" }],
})
assert.ok(!(valid instanceof Promise))
assert.ok(!("issues" in valid))

const invalid = WebSearchPlanOutput["~standard"].validate({})
assert.ok(!(invalid instanceof Promise))
assert.ok("issues" in invalid)

makePlannerAgent("gpt-5.4-mini", 5)
makeSearchAgent("gpt-5.4-mini")
makeWriterAgent("gpt-5.4-mini")
makeEmailAgent("gpt-5.4-mini", () =>
  Effect.fail(new DeliveryError({ cause: "unused" })),
)

const mailSchema = OutboundMailParameters["~standard"].jsonSchema.input({
  target: "draft-2020-12",
})
assert.equal(mailSchema["type"], "object")

const emailSettings = await Effect.runPromise(
  loadSettings.pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({
        USE_EMAIL: "true",
        EMAIL_ADDRESS: "me@example.com",
        EMAIL_SMTP_SERVER: "smtp.example.com",
        EMAIL_APP_PASSWORD: "secret",
        HOW_MANY_SEARCHES: "3",
        DEFAULT_MODEL_NAME: "gpt-5.4-mini",
      }),
    ),
  ),
)
assert.equal(emailSettings.howManySearches, 3)
assert.equal(emailSettings.model, "gpt-5.4-mini")
assert.equal(emailSettings.email?.address, "me@example.com")

const noEmailSettings = await Effect.runPromise(
  loadSettings.pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({}),
    ),
  ),
)
assert.equal(noEmailSettings.email, null)

const emptyPlan = WebSearchPlanOutput["~standard"].validate({ searches: [] })
assert.ok(!(emptyPlan instanceof Promise))
assert.ok("issues" in emptyPlan)

const missingEmail = await Effect.runPromise(
  loadSettings.pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({ USE_EMAIL: "true" }),
    ),
    Effect.matchEffect({
      onSuccess: () => Effect.fail("expected missing email settings to fail"),
      onFailure: (error) => Effect.succeed(error._tag),
    }),
  ),
)
assert.equal(missingEmail, "ConfigError")

const zeroSearches = await Effect.runPromise(
  loadSettings.pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({
        HOW_MANY_SEARCHES: "0",
      }),
    ),
    Effect.matchEffect({
      onSuccess: () => Effect.fail("expected zero searches to fail"),
      onFailure: (error) => Effect.succeed(error._tag),
    }),
  ),
)
assert.equal(zeroSearches, "InvalidSettings")

const progress = await Effect.runPromise(
  Effect.gen(function* () {
    const queue = yield* Queue.unbounded<string, string | Cause.Done>()
    yield* Effect.forkScoped(
      Effect.gen(function* () {
        yield* Queue.offer(queue, "planned")
        yield* Queue.offer(queue, "searching")
      }).pipe(Effect.ensuring(Queue.end(queue))),
    )
    return yield* Stream.fromQueue(queue).pipe(Stream.runCollect)
  }).pipe(Effect.scoped),
)
assert.deepEqual(progress, ["planned", "searching"])

const failedProgress = await Effect.runPromiseExit(
  Effect.gen(function* () {
    const queue = yield* Queue.unbounded<string, string | Cause.Done>()
    yield* Effect.forkScoped(
      Effect.fail("search failed").pipe(
        Effect.tapError((error) => Queue.fail(queue, error)),
        Effect.ignore,
        Effect.ensuring(Queue.end(queue)),
      ),
    )
    return yield* Stream.fromQueue(queue).pipe(Stream.runCollect)
  }).pipe(Effect.scoped),
)
assert.equal(failedProgress._tag, "Failure")

await withTrace("Schema check", async (trace) => {
  const snapshot = getCurrentTraceContext() ?? { trace }
  const seen = await Effect.runPromise(
    Effect.sync(() =>
      withTraceContext(snapshot, () => getCurrentTrace()?.traceId ?? null),
    ),
  )
  assert.equal(seen, trace.traceId)
})

console.log("check ok")
