// Lossless JSON syntax diagnostics for the request-body editor.
//
// The CodeMirror JSON language is based on the Lezer JSON grammar, so syntax
// errors can be collected from the parsed tree without JSON.parse/JSON.stringify
// or any rewrite of the document. The message is supplied by the caller so the
// UI can localize it at render time.
//
// Important: CodeMirror's parser is incremental. An incomplete parse tree may
// still contain a temporary error node at its current parse boundary. Consumers
// must only trust diagnostics when `complete` is true; the editor schedules
// bounded full-document parsing and shows a "checking" state until then.
import type { EditorState } from '@codemirror/state'
import type { Diagnostic } from '@codemirror/lint'
import { syntaxTree, syntaxTreeAvailable } from '@codemirror/language'

/** Upper bound on returned diagnostics/decorations, independent of document size. */
export const JSON_DIAGNOSTIC_LIMIT = 100

type SyntaxTree = ReturnType<typeof syntaxTree>

export interface JsonSyntaxDiagnosticsResult {
  diagnostics: Diagnostic[]
  /** True when at least one more error exists beyond the diagnostic limit. */
  truncated: boolean
  /** True only when the parser finished the whole document; false means "unknown, still checking". */
  complete: boolean
}

/**
 * Collect bounded error-node diagnostics from a syntax tree.
 * The caller must only treat the result as authoritative for a complete tree.
 */
export function collectJsonSyntaxDiagnostics(
  tree: SyntaxTree,
  docLength: number,
  message: string,
  limit: number = JSON_DIAGNOSTIC_LIMIT
): { diagnostics: Diagnostic[]; truncated: boolean } {
  const max = Math.max(1, Math.floor(limit))
  const out: Diagnostic[] = []
  if (docLength <= 0) return { diagnostics: out, truncated: false }
  const seen = new Set<string>()
  const cursor = tree.cursor()
  do {
    if (!cursor.type.isError) continue
    // An error at the very end of the document still needs a non-empty range
    // so it can be underlined and marked in the lint gutter.
    const from = Math.min(cursor.from, Math.max(0, docLength - 1))
    const to = Math.min(docLength, Math.max(from + 1, cursor.to))
    if (to <= from) continue
    const key = `${from}:${to}`
    if (seen.has(key)) continue
    if (out.length >= max) return { diagnostics: out, truncated: true }
    seen.add(key)
    out.push({ from, to, severity: 'error', message })
  } while (cursor.next())
  return { diagnostics: out, truncated: false }
}

/**
 * Return diagnostics only when CodeMirror has a complete syntax tree for the
 * whole document. For an incomplete (still parsing) tree, return no diagnostics
 * and `complete: false` — never a premature "valid" or "invalid" conclusion.
 */
export function jsonSyntaxDiagnostics(
  state: EditorState,
  message: string,
  limit: number = JSON_DIAGNOSTIC_LIMIT
): JsonSyntaxDiagnosticsResult {
  const length = state.doc.length
  if (length === 0) return { diagnostics: [], truncated: false, complete: true }
  if (!syntaxTreeAvailable(state, length)) return { diagnostics: [], truncated: false, complete: false }
  // Whitespace-only content has no JSON value but should not show a syntax
  // error while the user is preparing to type. Only run this once fully parsed.
  if (state.sliceDoc().trim().length === 0) return { diagnostics: [], truncated: false, complete: true }
  const result = collectJsonSyntaxDiagnostics(syntaxTree(state), length, message, limit)
  return { ...result, complete: true }
}
