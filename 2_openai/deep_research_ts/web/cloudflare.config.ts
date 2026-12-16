import { bindings, defineConfig } from "cf/config"
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" }

export default defineConfig({
  worker: {
    name: "deep-research",
    compatibilityDate: "2026-12-08",
    // @openai/agents loads its workerd build, which uses node:async_hooks, node:crypto and node:stream.
    compatibilityFlags: ["nodejs_compat"],
    entrypoint,
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    observability: { enabled: true },
    env: {
      OPENAI_API_KEY: bindings.secret(),
      DEFAULT_MODEL_NAME: bindings.text("gpt-5.4-mini"),
      HOW_MANY_SEARCHES: bindings.text("5"),
    },
  },
})
