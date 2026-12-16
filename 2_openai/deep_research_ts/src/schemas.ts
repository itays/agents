import { Schema } from "effect"
import { agentSchema } from "./agentSchema.js"

const described = (description: string) =>
  Schema.String.pipe(Schema.annotate({ description }))

export const WebSearchItem = Schema.Struct({
  reason: described(
    "Your reasoning for why this search is important to the query.",
  ),
  query: described("The search term to use for the web search."),
})

export const WebSearchPlan = Schema.Struct({
  searches: Schema.Array(WebSearchItem)
    .check(Schema.isMinLength(1))
    .pipe(
      Schema.annotate({
        description:
          "A list of web searches to perform to best answer the query.",
      }),
    ),
})

export type WebSearchItem = typeof WebSearchItem.Type
export type WebSearchPlan = typeof WebSearchPlan.Type

export const ReportData = Schema.Struct({
  short_summary: described("A short 2-3 sentence summary of the findings."),
  markdown_report: described("The final report"),
  follow_up_questions: Schema.Array(
    Schema.String.pipe(
      Schema.annotate({ description: "A suggested topic to research further" }),
    ),
  ).pipe(
    Schema.annotate({ description: "Suggested topics to research further" }),
  ),
})

export type ReportData = typeof ReportData.Type

export const OutboundMail = Schema.Struct({
  subject: described("The subject of the email"),
  text_body: described("The body of the email as plain text"),
  html_body: described("The HTML body of the email"),
})

export type OutboundMail = typeof OutboundMail.Type

export const WebSearchPlanOutput = agentSchema(WebSearchPlan)
export const ReportDataOutput = agentSchema(ReportData)
export const OutboundMailParameters = agentSchema(OutboundMail)
