/**
 * Request-body media-type normalization and deterministic selection.
 *
 * Matching uses only the media-type essence (type/subtype, trimmed and
 * lowercased, without parameters). The originally declared string is kept for
 * the automatic Content-Type and for Schema display so required parameters
 * such as charset survive untouched.
 */
export type BodyMode = 'none' | 'form-data' | 'x-www-form-urlencoded' | 'raw' | 'binary'
export type RawType = 'text' | 'javascript' | 'json' | 'html' | 'xml'

export function mediaTypeEssence(value: string): string {
  const semi = value.indexOf(';')
  return (semi >= 0 ? value.slice(0, semi) : value).trim().toLowerCase()
}

function hasMediaParameters(value: string): boolean {
  const semi = value.indexOf(';')
  if (semi < 0) return false
  return value
    .slice(semi + 1)
    .split(';')
    .some((part) => part.trim().length > 0)
}

/** application/json (canonical or parameterized) and any subtype ending in +json. */
export function isJsonMediaType(value: string): boolean {
  const essence = mediaTypeEssence(value)
  return essence === 'application/json' || (essence.includes('/') && essence.endsWith('+json'))
}

/**
 * JSON preference: canonical application/json without parameters, then
 * parameterized application/json, then vendor/structured +json media types.
 */
export function jsonMediaPriority(value: string): number {
  if (!isJsonMediaType(value)) return Number.POSITIVE_INFINITY
  if (mediaTypeEssence(value) === 'application/json') return hasMediaParameters(value) ? 1 : 0
  return 2
}

function pickJsonMedia(mediaTypes: readonly string[]): string | undefined {
  let best: { raw: string; rank: number; index: number } | undefined
  mediaTypes.forEach((raw, index) => {
    const rank = jsonMediaPriority(raw)
    if (!Number.isFinite(rank)) return
    if (!best || rank < best.rank || (rank === best.rank && index < best.index)) best = { raw, rank, index }
  })
  return best?.raw
}

export function rawContentType(type: RawType): string {
  const map: Record<RawType, string> = {
    text: 'text/plain',
    javascript: 'application/javascript',
    json: 'application/json',
    html: 'text/html',
    xml: 'application/xml'
  }
  return map[type]
}

/** Detect the debugger body mode from normalized media-type essence. */
export function detectBodyMedia(ct: string): { mode: BodyMode; rawType: RawType } {
  const essence = mediaTypeEssence(ct)
  if (essence === 'multipart/form-data') return { mode: 'form-data', rawType: 'json' }
  if (essence === 'application/x-www-form-urlencoded') return { mode: 'x-www-form-urlencoded', rawType: 'json' }
  if (isJsonMediaType(ct)) return { mode: 'raw', rawType: 'json' }
  if (essence === 'application/xml' || essence === 'text/xml' || essence.endsWith('+xml')) return { mode: 'raw', rawType: 'xml' }
  if (essence === 'text/html' || essence === 'application/html') return { mode: 'raw', rawType: 'html' }
  if (essence === 'application/javascript') return { mode: 'raw', rawType: 'javascript' }
  if (essence.startsWith('text/')) return { mode: 'raw', rawType: 'text' }
  if (
    essence === 'application/octet-stream' ||
    essence === '*/*' ||
    essence.startsWith('image/') ||
    essence.startsWith('video/') ||
    essence.startsWith('audio/')
  ) {
    return { mode: 'binary', rawType: 'json' }
  }
  return { mode: 'raw', rawType: 'text' }
}

/**
 * Pick the initial declared media type for the debugger:
 * JSON (canonical > parameterized > +json), multipart, urlencoded, then the
 * first declared type. Returns the original declaration key.
 */
export function pickPreferredBodyMedia(mediaTypes: readonly string[]): string | undefined {
  const json = pickJsonMedia(mediaTypes)
  if (json !== undefined) return json
  const multipart = mediaTypes.find((raw) => mediaTypeEssence(raw) === 'multipart/form-data')
  if (multipart !== undefined) return multipart
  const urlencoded = mediaTypes.find((raw) => mediaTypeEssence(raw) === 'application/x-www-form-urlencoded')
  if (urlencoded !== undefined) return urlencoded
  return mediaTypes[0]
}

/**
 * Pick the declared media type matching a selected body mode / raw type.
 * For raw JSON this applies the canonical > parameterized > vendor priority.
 * Returns the original declaration key, or undefined when no compatible media
 * type is declared (never returns an unrelated type as a schema fallback).
 */
export function selectDeclaredMediaType(
  mediaTypes: readonly string[],
  mode: BodyMode,
  rawType: RawType,
  binaryContentType = 'application/octet-stream'
): string | undefined {
  if (mode === 'none') return undefined
  if (mode === 'raw' && rawType === 'json') return pickJsonMedia(mediaTypes)
  if (mode === 'binary') {
    const wanted = mediaTypeEssence(binaryContentType)
    return mediaTypes.find((raw) => mediaTypeEssence(raw) === wanted)
  }
  return mediaTypes.find((raw) => {
    const detected = detectBodyMedia(raw)
    return detected.mode === mode && (mode !== 'raw' || detected.rawType === rawType)
  })
}
