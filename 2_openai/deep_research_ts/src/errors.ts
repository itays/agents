import { Data } from "effect"

export class InvalidSettings extends Data.TaggedError("InvalidSettings")<{
  readonly message: string
}> {}

export class AgentRunError extends Data.TaggedError("AgentRunError")<{
  readonly agent: string
  readonly cause: unknown
}> {}

export class MissingOutput extends Data.TaggedError("MissingOutput")<{
  readonly agent: string
}> {}

export class DeliveryError extends Data.TaggedError("DeliveryError")<{
  readonly cause: unknown
}> {}
