import { Effect } from "effect"
import {
  run,
  withTraceContext,
  type Agent,
  type TraceContextSnapshot,
} from "@openai/agents"
import { AgentRunError, MissingOutput } from "./errors.js"

export const runAgent = <TAgent extends Agent<any, any>>(
  agent: TAgent,
  input: string,
  trace: TraceContextSnapshot | null,
) =>
  Effect.tryPromise({
    try: (signal) =>
      withTraceContext(trace, () => run(agent, input, { signal })),
    catch: (cause) => new AgentRunError({ agent: agent.name, cause }),
  }).pipe(
    Effect.flatMap((result) => {
      if (result.finalOutput === undefined) {
        return Effect.fail(new MissingOutput({ agent: agent.name }))
      }
      return Effect.succeed(result.finalOutput)
    }),
  )
