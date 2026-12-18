<script setup lang="ts">
/**
 * Controlled JSON request-body editor built on CodeMirror 6.
 *
 * - The parent owns the raw text (`modelValue`); the document text is the only
 *   value emitted back. No JSON.parse/stringify ever touches the document.
 * - Editing is deliberately additive to CodeMirror's core: the JSON language
 *   provides highlighting, indentation, bracket matching and folding; a
 *   lossless Lezer-tree checker produces localized syntax diagnostics only
 *   after the whole document has been parsed. Full parsing is sliced across
 *   timer ticks and superseded/cancelled on every edit and on unmount.
 * - Extensions are themed with YaoDoc CSS variables, so the four themes switch
 *   without re-creating the EditorView or touching the document/history.
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Annotation, Compartment, EditorState, type Extension } from '@codemirror/state'
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  placeholder
} from '@codemirror/view'
import {
  HighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
  forceParsing,
  indentOnInput,
  indentUnit,
  syntaxHighlighting
} from '@codemirror/language'
import { defaultKeymap, history, historyKeymap, indentWithTab, isolateHistory, redo } from '@codemirror/commands'
import { json } from '@codemirror/lang-json'
import { diagnosticCount, lintGutter, setDiagnostics, type Diagnostic } from '@codemirror/lint'
import { tags } from '@lezer/highlight'
import { useI18n } from '@/i18n'
import { JSON_DIAGNOSTIC_LIMIT, jsonSyntaxDiagnostics } from '@/utils/json-editor-lint'

const props = withDefaults(
  defineProps<{
    modelValue: string
    placeholder?: string
    ariaLabel?: string
  }>(),
  { placeholder: '', ariaLabel: '' }
)
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()

const { t, locale } = useI18n()
const host = ref<HTMLDivElement | null>(null)
const syntaxErrorCount = ref(0)
type SyntaxStatus = 'idle' | 'checking' | 'valid' | 'invalid'
const syntaxStatus = ref<SyntaxStatus>('idle')
const diagnosticsTruncated = ref(false)
let view: EditorView | null = null
let resizeObserver: ResizeObserver | null = null

// Bounded background full-document checking. Input handlers only debounce and
// invalidate; parsing work happens in short slices so typing stays responsive.
const CHECK_DEBOUNCE_MS = 140
const CHECK_SLICE_MS = 8
let checkGeneration = 0
let checkTimer: ReturnType<typeof setTimeout> | null = null
let sliceTimer: ReturnType<typeof setTimeout> | null = null
let sliceWake: (() => void) | null = null
let disposed = false
let lastDiagnosticRanges: Array<Pick<Diagnostic, 'from' | 'to'>> = []

/** Marks transactions that mirror an external v-model update, so they are not echoed back. */
const externalSync = Annotation.define<boolean>()
const placeholderCompartment = new Compartment()
const attributesCompartment = new Compartment()

const highlightStyle = HighlightStyle.define([
  // Editor-specific tokens: darker/lighter than the shared --yaodoc-tok-* so
  // every token stays >= 4.5:1 on normal, active-line, selection and
  // active-selection backgrounds. Shared viewer/example colors are untouched.
  { tag: tags.propertyName, color: 'var(--yaodoc-json-key)' },
  { tag: tags.string, color: 'var(--yaodoc-json-str)' },
  { tag: tags.number, color: 'var(--yaodoc-json-num)' },
  { tag: tags.bool, color: 'var(--yaodoc-json-bool)' },
  { tag: tags.null, color: 'var(--yaodoc-json-null)' },
  { tag: [tags.punctuation, tags.separator, tags.bracket], color: 'var(--yaodoc-json-punct)' },
  { tag: tags.invalid, color: 'var(--el-color-danger)' }
])

const editorTheme = EditorView.theme({
  '&': {
    color: 'var(--yaodoc-text)',
    backgroundColor: 'var(--yaodoc-panel)',
    border: '1px solid var(--yaodoc-border)',
    borderRadius: '8px',
    fontSize: '13px',
    overflow: 'hidden',
    minHeight: '260px'
  },
  '&.cm-focused': {
    outline: 'none',
    borderColor: 'var(--yaodoc-primary)',
    boxShadow: '0 0 0 2px var(--yaodoc-primary-soft2)'
  },
  '.cm-scroller': {
    fontFamily: "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace",
    lineHeight: '1.6',
    maxHeight: '420px',
    overflow: 'auto'
  },
  '.cm-content': {
    padding: '8px 0',
    caretColor: 'var(--yaodoc-text)',
    minHeight: '244px'
  },
  '.cm-gutters': {
    backgroundColor: 'var(--yaodoc-bg)',
    color: 'var(--yaodoc-muted)',
    borderRight: '1px solid var(--yaodoc-border)'
  },
  '.cm-lineNumbers .cm-gutterElement': {
    padding: '0 8px 0 10px',
    minWidth: '32px'
  },
  // Keep the current-line tint translucent: drawSelection paints selection
  // beneath line content, so an opaque active-line background would hide the
  // drawn selection on the caret's line.
  '.cm-activeLine': { backgroundColor: 'var(--yaodoc-editor-active-line-bg)' },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--yaodoc-editor-active-line-bg)',
    color: 'var(--yaodoc-text)'
  },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--yaodoc-text)' },
  '.cm-matchingBracket': {
    backgroundColor: 'var(--yaodoc-primary-soft)',
    outline: '1px solid var(--yaodoc-primary)'
  },
  '.cm-nonmatchingBracket': { color: 'var(--el-color-danger)' },
  '.cm-foldGutter .cm-gutterElement': { color: 'var(--yaodoc-muted)', cursor: 'pointer' },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--yaodoc-primary-soft2)',
    border: '1px solid var(--yaodoc-border)',
    color: 'var(--yaodoc-subtext)',
    margin: '0 4px',
    padding: '0 4px',
    borderRadius: '4px'
  },
  '.cm-lintRange-error': {
    backgroundImage: 'none',
    textDecoration: 'underline wavy var(--el-color-danger)',
    textUnderlineOffset: '3px'
  },
  '.cm-lint-marker-error': { color: 'var(--el-color-danger)' },
  '.cm-tooltip': {
    backgroundColor: 'var(--yaodoc-panel)',
    color: 'var(--yaodoc-text)',
    border: '1px solid var(--yaodoc-border)'
  },
  '.cm-tooltip-lint': { backgroundColor: 'var(--yaodoc-panel)' },
  '.cm-diagnostic-error': { borderLeftColor: 'var(--el-color-danger)' },
  '.cm-placeholder': { color: 'var(--yaodoc-muted)', fontStyle: 'normal' }
})

function contentAttributes(): Record<string, string> {
  return {
    spellcheck: 'false',
    autocapitalize: 'off',
    autocomplete: 'off',
    'aria-label': props.ariaLabel || props.placeholder || t('try.jsonBodyEditorLabel'),
    'aria-multiline': 'true'
  }
}

function placeholderExtension() {
  return placeholder(props.placeholder || '')
}

function lintMessage(): string {
  return t('try.jsonSyntaxError')
}

function localizedDiagnostics(ranges: Array<Pick<Diagnostic, 'from' | 'to'>>): Diagnostic[] {
  const message = lintMessage()
  return ranges.map(({ from, to }) => ({ from, to, severity: 'error', message }))
}

function clearScheduledCheck(): void {
  if (checkTimer !== null) {
    clearTimeout(checkTimer)
    checkTimer = null
  }
  if (sliceTimer !== null) {
    clearTimeout(sliceTimer)
    sliceTimer = null
  }
  const wake = sliceWake
  sliceWake = null
  wake?.()
}

function yieldCheckSlice(): Promise<void> {
  return new Promise((resolve) => {
    sliceWake = resolve
    sliceTimer = setTimeout(() => {
      sliceTimer = null
      sliceWake = null
      resolve()
    }, 0)
  })
}

/** Clear mapped-old diagnostics shortly after a document change; never apply to a newer document. */
function clearLintSoon(generation: number): void {
  queueMicrotask(() => {
    if (disposed || !view || generation !== checkGeneration) return
    if (diagnosticCount(view.state) > 0) view.dispatch(setDiagnostics(view.state, []))
  })
}

function invalidateAndScheduleCheck(delay = CHECK_DEBOUNCE_MS): void {
  checkGeneration++
  const generation = checkGeneration
  clearScheduledCheck()
  lastDiagnosticRanges = []
  diagnosticsTruncated.value = false
  syntaxErrorCount.value = 0
  if (disposed || !view || view.state.doc.length === 0) {
    syntaxStatus.value = 'idle'
    return
  }
  syntaxStatus.value = 'checking'
  clearLintSoon(generation)
  checkTimer = setTimeout(() => {
    checkTimer = null
    void runCheck(generation)
  }, delay)
}

async function runCheck(generation: number): Promise<void> {
  while (!disposed && view && generation === checkGeneration) {
    const targetLength = view.state.doc.length
    if (targetLength === 0) {
      syntaxStatus.value = 'idle'
      syntaxErrorCount.value = 0
      diagnosticsTruncated.value = false
      return
    }
    // forceParsing advances the Lezer parser for at most CHECK_SLICE_MS and
    // updates the editor state once the requested position is reached. It
    // parses to the explicit document end, independent of the viewport.
    const done = forceParsing(view, targetLength, CHECK_SLICE_MS)
    if (disposed || !view || generation !== checkGeneration) return
    if (view.state.doc.length !== targetLength) {
      invalidateAndScheduleCheck()
      return
    }
    if (done) {
      const result = jsonSyntaxDiagnostics(view.state, lintMessage())
      if (result.complete) {
        lastDiagnosticRanges = result.diagnostics.map(({ from, to }) => ({ from, to }))
        diagnosticsTruncated.value = result.truncated
        syntaxErrorCount.value = result.diagnostics.length
        syntaxStatus.value = result.diagnostics.length > 0 ? 'invalid' : 'valid'
        // Dispatching diagnostics is not a document edit; positions belong to
        // this exact, fully parsed document state.
        view.dispatch(setDiagnostics(view.state, result.diagnostics))
        return
      }
    }
    await yieldCheckSlice()
  }
}

function refreshDiagnosticMessages(): void {
  if (!view || lastDiagnosticRanges.length === 0) return
  view.dispatch(setDiagnostics(view.state, localizedDiagnostics(lastDiagnosticRanges)))
}

/** Apply the lossless Format result as its own undo boundary (without clearing history). */
function applyFormat(next: string): void {
  if (!view) return
  const current = view.state.doc.toString()
  if (current === next) return
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: next },
    annotations: isolateHistory.of('full')
  })
}

function extensions(): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    dropCursor(),
    indentOnInput(),
    bracketMatching(),
    highlightActiveLine(),
    syntaxHighlighting(highlightStyle),
    json(),
    indentUnit.of('  '),
    EditorState.tabSize.of(2),
    EditorState.allowMultipleSelections.of(true),
    // CodeMirror binds Mod-y on Windows, Ctrl-Shift-z on Linux and Mod-Shift-z
    // on macOS. Add Mod-Shift-z everywhere as well for familiar Windows redo.
    keymap.of([{ key: 'Mod-Shift-z', run: redo }, ...defaultKeymap, ...historyKeymap, ...foldKeymap, indentWithTab]),
    editorTheme,
    lintGutter(),
    placeholderCompartment.of(placeholderExtension()),
    attributesCompartment.of(EditorView.contentAttributes.of(contentAttributes())),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        if (!update.transactions.some((tr) => tr.annotation(externalSync))) {
          emit('update:modelValue', update.state.doc.toString())
        }
        invalidateAndScheduleCheck()
      } else {
        syntaxErrorCount.value = diagnosticCount(update.state)
      }
    })
  ]
}

onMounted(() => {
  if (!host.value) return
  view = new EditorView({
    state: EditorState.create({ doc: props.modelValue, extensions: extensions() }),
    parent: host.value
  })
  // Tabs are kept alive with v-show. Re-measure when the host becomes visible
  // again so line wrapping, gutters, and selections recover their geometry.
  if (host.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => view?.requestMeasure())
    resizeObserver.observe(host.value)
  }
  invalidateAndScheduleCheck(0)
})

watch(
  () => props.modelValue,
  (next) => {
    if (!view) return
    const current = view.state.doc.toString()
    if (current === next) return
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: next },
      annotations: externalSync.of(true)
    })
  }
)

watch(
  [() => props.placeholder, () => props.ariaLabel, locale],
  () => {
    if (!view) return
    view.dispatch({
      effects: [
        placeholderCompartment.reconfigure(placeholderExtension()),
        attributesCompartment.reconfigure(EditorView.contentAttributes.of(contentAttributes()))
      ]
    })
    // Re-localize existing diagnostics immediately. Status labels are reactive
    // template text; a check still in progress shows the new "checking" label.
    refreshDiagnosticMessages()
  }
)

watch(locale, () => {
  if (view) view.requestMeasure()
})

function focus(): void {
  view?.focus()
}

function requestMeasure(): void {
  view?.requestMeasure()
}

/** Exposed for layout refresh and focused component tests; the raw text remains the v-model. */
function getView(): EditorView | null {
  return view
}

defineExpose({ focus, requestMeasure, getView, applyFormat })

onBeforeUnmount(() => {
  disposed = true
  checkGeneration++
  clearScheduledCheck()
  resizeObserver?.disconnect()
  resizeObserver = null
  view?.destroy()
  view = null
})
</script>

<template>
  <div
    class="jbe"
    :data-json-status="syntaxStatus"
    :data-json-diagnostics="syntaxErrorCount"
    :data-json-diagnostics-truncated="diagnosticsTruncated ? 'true' : undefined"
  >
    <div
      ref="host"
      class="jbe-host"
      :data-json-invalid="syntaxErrorCount > 0 ? 'true' : undefined"
      :aria-busy="syntaxStatus === 'checking' ? 'true' : undefined"
    />
    <div v-if="syntaxStatus === 'checking'" class="jbe-status" role="status" aria-live="polite">
      {{ t('try.jsonSyntaxChecking') }}
    </div>
    <div v-else-if="syntaxErrorCount > 0" class="jbe-error" role="status" aria-live="polite">
      <span>{{ t('try.jsonSyntaxError') }}</span>
      <span v-if="diagnosticsTruncated">
        {{ t('try.jsonSyntaxErrorsLimited', { limit: JSON_DIAGNOSTIC_LIMIT }) }}
      </span>
    </div>
  </div>
</template>

<style scoped>
.jbe {
  min-width: 0;
}
.jbe-host {
  min-width: 0;
}
/*
 * drawSelection paints selections as .cm-selectionBackground markers in
 * .cm-selectionLayer and suppresses the native ::selection with an !important
 * transparent rule. CodeMirror's focused base-theme selector is more specific
 * than the former theme rule, so the default lavender (#d7d4f0) won. Override
 * the drawn markers explicitly for both focused and unfocused editors; never
 * fight the native selection, which remains suppressed by drawSelection.
 */
.jbe-host :deep(.cm-editor > .cm-scroller > .cm-selectionLayer .cm-selectionBackground) {
  background-color: var(--yaodoc-editor-selection-bg) !important;
}
.jbe-error {
  margin-top: 6px;
  padding: 4px 10px;
  border: 1px solid color-mix(in srgb, var(--el-color-danger) 45%, var(--yaodoc-border));
  border-radius: 6px;
  background: color-mix(in srgb, var(--el-color-danger) 8%, var(--yaodoc-panel));
  color: var(--el-color-danger);
  font-size: 12px;
  line-height: 1.5;
}
.jbe-error > span + span {
  margin-left: 6px;
}
.jbe-status {
  margin-top: 6px;
  padding: 4px 10px;
  border: 1px solid var(--yaodoc-border);
  border-radius: 6px;
  background: var(--yaodoc-bg);
  color: var(--yaodoc-subtext);
  font-size: 12px;
  line-height: 1.5;
}
</style>
