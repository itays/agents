import { Cause, Effect, Exit, Stream } from "effect"
import { getCurrentTraceContext, withTrace } from "@openai/agents"
import { loadEnvFile } from "./env.js"
import { Messenger } from "./messenger.js"
import { runResearch } from "./researchManager.js"
import { loadSettings, Settings } from "./settings.js"
import { makeSmtpMessenger } from "./smtp.js"

loadEnvFile()

const query = process.argv.slice(2).join(" ").trim()

if (query.length === 0) {
  console.error('Usage: npm start -- "your research question"')
  process.exitCode = 1
} else {
  await withTrace("Research trace", async (trace) => {
    const traceContext = getCurrentTraceContext() ?? { trace }
    const program = runResearch(query, traceContext).pipe(
      Stream.runForEach((update) =>
        Effect.sync(() => {
          if (update._tag === "Status") {
            console.log(update.message)
            return
          }
          console.log("\n" + update.report.markdown_report)
        }),
      ),
      Effect.provideServiceEffect(Messenger, makeSmtpMessenger),
      Effect.provideServiceEffect(Settings, loadSettings),
    )

    const exit = await Effect.runPromiseExit(program)
    if (Exit.isFailure(exit)) {
      console.error(Cause.pretty(exit.cause))
      process.exitCode = 1
    }
  })
}
