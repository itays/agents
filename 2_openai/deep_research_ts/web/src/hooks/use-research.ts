import { useCallback, useReducer, useRef } from "react"
import { streamResearch, type Report, type ResearchEvent } from "@/lib/research"

type Run = { readonly query: string; readonly statuses: ReadonlyArray<string> }

export type ResearchState =
  | { readonly phase: "idle" }
  | (Run & { readonly phase: "running" })
  | (Run & { readonly phase: "done"; readonly report: Report })
  | (Run & { readonly phase: "failed"; readonly error: string })
  | (Run & { readonly phase: "stopped" })

type Action =
  | { readonly type: "start"; readonly query: string }
  | { readonly type: "event"; readonly event: ResearchEvent }
  | { readonly type: "fail"; readonly error: string }
  | { readonly type: "stop" }

const reducer = (state: ResearchState, action: Action): ResearchState => {
  if (action.type === "start") return { phase: "running", query: action.query, statuses: [] }
  if (state.phase !== "running") return state

  switch (action.type) {
    case "event": {
      const { event } = action
      switch (event._tag) {
        case "Status":
          return { ...state, statuses: [...state.statuses, event.message] }
        case "Report":
          return { ...state, phase: "done", report: event.report }
        case "Failed":
          return { ...state, phase: "failed", error: event.message }
      }
    }
    case "fail":
      return { ...state, phase: "failed", error: action.error }
    case "stop":
      return { ...state, phase: "stopped" }
  }
}

export const useResearch = () => {
  const [state, dispatch] = useReducer(reducer, { phase: "idle" })
  const controller = useRef<AbortController | null>(null)

  const start = useCallback(async (query: string) => {
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    dispatch({ type: "start", query })
    // A run that was stopped or replaced must not write into the current one.
    const send = (action: Action) => {
      if (!abort.signal.aborted) dispatch(action)
    }

    try {
      for await (const event of streamResearch(query, abort.signal)) {
        send({ type: "event", event })
      }
      // Ignored by the reducer when a Report or Failed event already ended the run.
      send({ type: "fail", error: "The server closed the stream before the report arrived." })
    } catch (error) {
      send({ type: "fail", error: error instanceof Error ? error.message : String(error) })
    }
  }, [])

  const stop = useCallback(() => {
    controller.current?.abort()
    dispatch({ type: "stop" })
  }, [])

  return { state, start, stop }
}
