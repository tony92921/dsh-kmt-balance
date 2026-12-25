/**
 * Wrap one auxiliary model stream and report its final provider usage without
 * changing any chunk, finish reason, error, or cancellation behaviour.
 *
 * @module dsh-kmt-connect/host/aux-usage-capture
 */

import type { AuxiliaryTokenUsage } from '../shared/balance-rpc'
import { auxiliaryUsageOf } from './aux-usage-store'

interface UsageChunkLike {
  readonly type: string
  readonly usage?: unknown
}

/**
 * Yield every chunk unchanged and invoke `onUsage` once with the last valid
 * usage sample when the stream settles (normally, by error, or by early return).
 * @param stream - wrapped model stream.
 * @param onUsage - observer for the last provider usage sample.
 * @returns the transparent chunk generator.
 */
export async function* observeAuxiliaryStream<TChunk extends UsageChunkLike>(
  stream: AsyncIterable<TChunk>,
  onUsage: (usage: AuxiliaryTokenUsage) => void,
): AsyncGenerator<TChunk> {
  let last: AuxiliaryTokenUsage | undefined
  try {
    for await (const chunk of stream) {
      if (chunk.type === 'usage') {
        const usage = auxiliaryUsageOf(chunk.usage)
        if (usage !== undefined) last = usage
      }
      yield chunk
    }
  } finally {
    if (last !== undefined) {
      try {
        onUsage(last)
      } catch {
        // Observability must never alter the stream outcome.
      }
    }
  }
}
