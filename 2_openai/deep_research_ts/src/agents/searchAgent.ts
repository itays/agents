import { Agent, webSearchTool } from "@openai/agents"

export const makeSearchAgent = (model: string) =>
  new Agent({
    name: "Search Agent",
    instructions: `You are a research assistant. Given a search term, you search the web for that term and
produce a concise summary of the results. The summary must be 2-3 paragraphs and less than 300 words.
Capture the main points and be succinct. Reply only with the summary.`,
    model,
    tools: [webSearchTool()],
    modelSettings: { toolChoice: "required" },
  })
