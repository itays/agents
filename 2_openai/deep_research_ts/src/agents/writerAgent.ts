import { Agent } from "@openai/agents"
import { ReportDataOutput } from "../schemas.js"

export const makeWriterAgent = (model: string) =>
  new Agent({
    name: "Writer Agent",
    instructions: `You are a senior researcher tasked with writing a cohesive report for a research query.
You will be provided with the original query, and some research.
Generate a comprehensive report based on the research and the query.
The final output should be in markdown format, and it should be lengthy and detailed. Aim
for 5-10 pages of content, at least 1000 words.`,
    model,
    outputType: ReportDataOutput,
  })
