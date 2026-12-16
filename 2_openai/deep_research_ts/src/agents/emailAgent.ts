import { Agent, tool } from "@openai/agents"
import { Effect } from "effect"
import type { MessengerShape } from "../messenger.js"
import { OutboundMailParameters } from "../schemas.js"

export const makeEmailAgent = (
  model: string,
  deliver: MessengerShape["deliver"],
) =>
  new Agent({
    name: "Email Agent",
    instructions: `You are provided with a detailed report. Use your tool to send an email, converting the report into
a clean, well presented HTML email with an appropriate subject line.`,
    model,
    tools: [
      tool({
        name: "send_email_tool",
        description: "Send an email with the given subject and body.",
        parameters: OutboundMailParameters,
        errorFunction: null,
        execute: async (mail) => {
          await Effect.runPromise(deliver(mail))
          return "Email sent successfully"
        },
      }),
    ],
    modelSettings: { toolChoice: "required" },
  })
