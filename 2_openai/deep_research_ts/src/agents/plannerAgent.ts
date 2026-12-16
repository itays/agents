import { Agent } from "@openai/agents"
import { WebSearchPlanOutput } from "../schemas.js"

export const makePlannerAgent = (model: string, howManySearches: number) =>
  new Agent({
    name: "Planner Agent",
    instructions: `You are a research assistant. Given a user query, come up with a set of web searches
to perform to best answer the query. Output ${howManySearches} terms to query for.`,
    model,
    outputType: WebSearchPlanOutput,
  })
