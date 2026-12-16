import { Config, Context, Effect } from "effect"
import { InvalidSettings } from "./errors.js"

export type EmailSettings = {
  readonly address: string
  readonly smtpServer: string
  readonly appPassword: string
}

export type SettingsShape = {
  readonly model: string
  readonly howManySearches: number
  // null unless USE_EMAIL=true. Then no report is emailed.
  readonly email: EmailSettings | null
}

export class Settings extends Context.Service<Settings, SettingsShape>()(
  "deep_research/Settings",
) {}

export const loadSettings: Effect.Effect<
  SettingsShape,
  Config.ConfigError | InvalidSettings
> = Effect.gen(function* () {
  const model = yield* Config.String("DEFAULT_MODEL_NAME").pipe(
    Config.withDefault("gpt-5.4-mini"),
  )
  const howManySearches = yield* Config.Int("HOW_MANY_SEARCHES").pipe(
    Config.withDefault(5),
  )
  if (howManySearches < 1) {
    return yield* new InvalidSettings({
      message: "HOW_MANY_SEARCHES must be a positive integer",
    })
  }

  const useEmail = yield* Config.Boolean("USE_EMAIL").pipe(
    Config.withDefault(false),
  )
  if (!useEmail) return { model, howManySearches, email: null }

  const address = yield* Config.String("EMAIL_ADDRESS")
  const smtpServer = yield* Config.String("EMAIL_SMTP_SERVER")
  const appPassword = yield* Config.String("EMAIL_APP_PASSWORD")
  return {
    model,
    howManySearches,
    email: { address, smtpServer, appPassword },
  }
})
