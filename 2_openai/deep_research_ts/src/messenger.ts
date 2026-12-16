import { Context, type Effect } from "effect"
import type { DeliveryError } from "./errors.js"
import type { OutboundMail } from "./schemas.js"

export type MessengerShape = {
  readonly deliver: (mail: OutboundMail) => Effect.Effect<void, DeliveryError>
}

// null when email is turned off. The Cloudflare Worker always provides null.
export class Messenger extends Context.Service<
  Messenger,
  MessengerShape | null
>()("deep_research/Messenger") {}
