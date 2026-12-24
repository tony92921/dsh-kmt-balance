/**
 * Tiny live probes for the two capabilities the station's catalog does not
 * describe: which reasoning efforts a model accepts, and whether it can
 * actually read an image.
 *
 * Cost is bounded on purpose:
 *  - each effort probe asks for one output token at most (`max_tokens: 1`);
 *  - the image probe uses a 24x24, 92-byte PNG and asks for at most 24 tokens;
 *  - every request has a hard timeout and is sent one at a time by the caller.
 *
 * `reasoning_effort: "none"` is probed as a helper for the image request (it
 * lets a reasoning model answer the colour question without spending its
 * output budget on hidden reasoning). It is not stored as a DSH effort: DSH's
 * own `off` already means "send no reasoning_effort", preserving the model's
 * default behaviour.
 *
 * @module dsh-kmt-balance/host/model-probe
 */

import type { ModelCapabilityView } from '../shared/balance-rpc'

const PROBE_BASE_URL = 'https://api.52pay.com/v1'
/** Levels DSH can expose besides `off`. */
const EFFORT_CANDIDATES = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
const TEXT_PROBE_MAX_TOKENS = 1
const IMAGE_PROBE_MAX_TOKENS = 24
const PROBE_TIMEOUT_MS = 20_000

/** 24x24 PNG: three horizontal bands — green, red, blue (top to bottom). */
const IMAGE_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAI0lEQVR4nGNgOMFAHTRq0Ig26D+V0KhBI9ugweimUYOGnEEAeBgUn3M2w9QAAAAASUVORK5CYII='
const IMAGE_PROMPT = 'This image has three horizontal bands. Reply with their colors top to bottom, comma separated.'

type ThinkingFormat = 'openai' | 'qwen'

/** Options for one model's capability probe. */
export interface ModelProbeOptions {
  model: string
  apiKey: string
  /** How the model's route dispatches thinking. Defaults to openai. */
  thinkingFormat?: ThinkingFormat
  /** Injectable for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch
  baseUrl?: string
  timeoutMs?: number
}

type ProbeReply =
  | { kind: 'accepted'; content: string; tokens?: number }
  | { kind: 'rejected'; message: string }
  | { kind: 'error'; message: string }

/** Pull a useful short message out of an upstream error body. */
function errorTextOf(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: unknown; message?: unknown; msg?: unknown }
    const error = parsed.error
    if (typeof error === 'string') return error
    if (typeof error === 'object' && error !== null) {
      const record = error as { message?: unknown; type?: unknown }
      const message = typeof record.message === 'string' ? record.message : ''
      if (message !== '') return message
    }
    if (typeof parsed.message === 'string' && parsed.message !== '') return parsed.message
    if (typeof parsed.msg === 'string' && parsed.msg !== '') return parsed.msg
  } catch {
    // Fall through to the clipped raw body.
  }
  return body.replace(/\s+/g, ' ').slice(0, 300)
}

function contentOf(parsed: unknown): string {
  if (typeof parsed !== 'object' || parsed === null) return ''
  const choices = (parsed as { choices?: unknown }).choices
  if (!Array.isArray(choices) || choices.length === 0) return ''
  const first = choices[0] as { message?: { content?: unknown } }
  const content = first?.message?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part
        if (typeof part === 'object' && part !== null && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text
        }
        return ''
      })
      .join(' ')
  }
  return ''
}

/** Total prompt + completion tokens reported by a successful response. */
function totalTokensOf(parsed: unknown): number | undefined {
  if (typeof parsed !== 'object' || parsed === null) return undefined
  const usage = (parsed as { usage?: unknown }).usage
  if (typeof usage !== 'object' || usage === null) return undefined
  const record = usage as Record<string, unknown>
  const total = record.total_tokens
  if (typeof total === 'number' && Number.isFinite(total) && total >= 0) return total
  const prompt = record.prompt_tokens
  const completion = record.completion_tokens
  if (
    typeof prompt === 'number' && Number.isFinite(prompt) && prompt >= 0
    && typeof completion === 'number' && Number.isFinite(completion) && completion >= 0
  ) return prompt + completion
  return undefined
}

/** Send one small non-streaming request and classify its answer. */
async function postProbe(
  options: ModelProbeOptions,
  body: Record<string, unknown>,
): Promise<ProbeReply> {
  const doFetch = options.fetchImpl ?? fetch
  const timeout = options.timeoutMs ?? PROBE_TIMEOUT_MS
  let res: Response
  try {
    res = await doFetch(`${options.baseUrl ?? PROBE_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${options.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    })
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error'
    const message = error instanceof Error ? error.message : String(error)
    return { kind: 'error', message: `${name}: ${message}` }
  }
  let text: string
  try {
    text = await res.text()
  } catch (error) {
    return { kind: 'error', message: error instanceof Error ? error.message : String(error) }
  }
  if (res.status >= 200 && res.status < 300) {
    // A 2xx may still carry an error object (some gateways do this for a
    // rejected parameter), so inspect the JSON rather than trusting the status.
    try {
      const parsed = JSON.parse(text) as { error?: unknown }
      if (parsed.error !== undefined && parsed.error !== null) {
        return { kind: 'rejected', message: errorTextOf(text) }
      }
      const tokens = totalTokensOf(parsed)
      return {
        kind: 'accepted',
        content: contentOf(parsed),
        ...tokens === undefined ? {} : { tokens },
      }
    } catch {
      return { kind: 'accepted', content: '' }
    }
  }
  if (res.status === 400 || res.status === 422) {
    return { kind: 'rejected', message: errorTextOf(text) }
  }
  return { kind: 'error', message: `HTTP ${String(res.status)}: ${errorTextOf(text)}` }
}

/** True when the reply names the three bands in the correct order. */
function colorAnswerMatches(content: string): boolean {
  const text = content.toLowerCase()
  const at = (words: string[]): number => {
    let best = Infinity
    for (const word of words) {
      const index = text.indexOf(word)
      if (index >= 0 && index < best) best = index
    }
    return best
  }
  const green = at(['green', '绿'])
  const red = at(['red', '红'])
  const blue = at(['blue', '蓝'])
  return green !== Infinity && red !== Infinity && blue !== Infinity && green < red && red < blue
}

/** Ask the model about a tiny three-colour PNG; true only on a correct answer. */
async function probeImage(
  options: ModelProbeOptions,
  acceptedEfforts: readonly string[],
  canDisableThinking: boolean,
): Promise<{ image?: boolean; error?: string; tokens?: number }> {
  const body: Record<string, unknown> = {
    model: options.model,
    stream: false,
    max_tokens: IMAGE_PROBE_MAX_TOKENS,
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: IMAGE_PROMPT },
        { type: 'image_url', image_url: { url: IMAGE_DATA_URL, detail: 'low' } },
      ],
    }],
  }
  if (options.thinkingFormat === 'qwen') {
    body.enable_thinking = false
  } else if (canDisableThinking) {
    body.reasoning_effort = 'none'
  } else if (acceptedEfforts.includes('low')) {
    body.reasoning_effort = 'low'
  } else if (acceptedEfforts.includes('minimal')) {
    body.reasoning_effort = 'minimal'
  }
  const reply = await postProbe(options, body)
  if (reply.kind === 'accepted') {
    return {
      image: colorAnswerMatches(reply.content),
      ...reply.tokens === undefined ? {} : { tokens: reply.tokens },
    }
  }
  if (reply.kind === 'rejected') {
    return { image: false, error: `image rejected: ${reply.message}` }
  }
  return { error: `image probe failed: ${reply.message}` }
}

/**
 * Probe one model. Never throws for a network failure: per-capability errors
 * are returned in the result so the UI can show them without discarding a
 * successful half of the probe.
 */
export async function probeModelCapabilities(options: ModelProbeOptions): Promise<ModelCapabilityView> {
  const errors: string[] = []
  const accepted: string[] = []
  let definitive = 0
  let canDisableThinking = false
  let totalTokens = 0
  let sawTokens = false
  const countTokens = (reply: ProbeReply): void => {
    if (reply.kind === 'accepted' && reply.tokens !== undefined) {
      totalTokens += reply.tokens
      sawTokens = true
    }
  }

  const textBody = (extra: Record<string, unknown>): Record<string, unknown> => ({
    model: options.model,
    stream: false,
    max_tokens: TEXT_PROBE_MAX_TOKENS,
    messages: [{ role: 'user', content: '1' }],
    ...extra,
  })

  if (options.thinkingFormat === 'qwen') {
    // The qwen route ignores reasoning_effort; it dispatches a boolean.
    const reply = await postProbe(options, textBody({ enable_thinking: true }))
    countTokens(reply)
    if (reply.kind === 'accepted') {
      accepted.push('low', 'high')
      definitive += 1
    } else if (reply.kind === 'rejected') {
      definitive += 1
    } else {
      errors.push(`thinking: ${reply.message}`)
    }
  } else {
    // `none` is not a DSH level we store; it only tells the image probe how to
    // avoid paying for hidden reasoning on a vision model.
    const offReply = await postProbe(options, textBody({ reasoning_effort: 'none' }))
    countTokens(offReply)
    if (offReply.kind === 'accepted') canDisableThinking = true
    else if (offReply.kind === 'error') errors.push(`none: ${offReply.message}`)

    for (const level of EFFORT_CANDIDATES) {
      const reply = await postProbe(options, textBody({ reasoning_effort: level }))
      countTokens(reply)
      if (reply.kind === 'accepted') {
        accepted.push(level)
        definitive += 1
      } else if (reply.kind === 'rejected') {
        definitive += 1
      } else {
        errors.push(`${level}: ${reply.message}`)
      }
    }
  }

  const result: ModelCapabilityView = {
    model: options.model,
    testedAt: new Date().toISOString(),
  }
  if (definitive > 0) result.efforts = accepted

  const image = await probeImage(options, accepted, canDisableThinking)
  if (image.image !== undefined) result.image = image.image
  if (image.tokens !== undefined) {
    totalTokens += image.tokens
    sawTokens = true
  }
  if (image.error !== undefined) errors.push(image.error)
  if (sawTokens) result.tokens = totalTokens
  if (errors.length > 0) result.error = errors.join('; ').slice(0, 600)
  return result
}
