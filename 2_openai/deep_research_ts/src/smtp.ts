import { Effect } from "effect"
import nodemailer from "nodemailer"
import { DeliveryError } from "./errors.js"
import type { MessengerShape } from "./messenger.js"
import type { OutboundMail } from "./schemas.js"
import { Settings, type EmailSettings } from "./settings.js"

// Node only: nodemailer needs raw TCP sockets, so the Cloudflare Worker never imports this file.
export const makeSmtpMessenger: Effect.Effect<
  MessengerShape | null,
  never,
  Settings
> = Effect.gen(function* () {
  const { email } = yield* Settings
  if (email === null) return null
  return {
    deliver: (mail: OutboundMail) => sendEmail(email, mail),
  }
})

const sendEmail = (
  email: EmailSettings,
  mail: OutboundMail,
): Effect.Effect<void, DeliveryError> =>
  Effect.tryPromise({
    try: (signal) => {
      const transport = nodemailer.createTransport({
        host: email.smtpServer,
        port: 587,
        secure: false,
        auth: {
          user: email.address,
          pass: email.appPassword,
        },
      })
      const abort = () => {
        transport.close()
      }
      if (signal.aborted) {
        abort()
        return Promise.reject(signal.reason)
      }
      signal.addEventListener("abort", abort, { once: true })
      return transport
        .sendMail({
          from: email.address,
          to: email.address,
          subject: mail.subject,
          text: mail.text_body,
          html: mail.html_body,
        })
        .finally(() => {
          signal.removeEventListener("abort", abort)
          transport.close()
        })
    },
    catch: (cause) => new DeliveryError({ cause }),
  }).pipe(Effect.asVoid)
