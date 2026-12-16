// Wire format between src/server.ts and web/. Types only, so web/ can import it without bundling server code.

export type Report = {
  readonly short_summary: string
  readonly markdown_report: string
  readonly follow_up_questions: ReadonlyArray<string>
}

export type ResearchEvent =
  | { readonly _tag: "Status"; readonly message: string }
  | { readonly _tag: "Report"; readonly report: Report }
  | { readonly _tag: "Failed"; readonly message: string }
