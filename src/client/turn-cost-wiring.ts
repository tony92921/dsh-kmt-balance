/**
 * Bind the assistant-action cost pill to the current Session's Chat store.
 *
 * A turn's durable `turn-tail` business data already carries the loaded
 * `TurnTokenUsage` and closing message id. The keyed hook resolves those facts
 * per message id so each rendered reply only observes its own Turn.
 *
 * @module dsh-kmt-balance/client/turn-cost-wiring
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { AuxiliaryUsageRecord } from '../shared/balance-rpc'
import type { TurnCostAuxiliaryCall, TurnCostFacts } from '../shared/turn-cost'
import { auxiliaryUsageSource } from './aux-usage-cache'
import { modelPriceSource } from './model-price-cache'
import type {
  ChatSnapshotLike,
  ChatTargetLike,
  KmtTurnCostInjected,
  TurnTailDataLike,
  TurnUsageLike,
} from './turn-cost-seat.types'

interface TurnBoundary {
  readonly turn: number
  readonly end: number
}

const boundariesBySnapshot = new WeakMap<object, readonly TurnBoundary[]>()

/** All completed Turn end times in the snapshot, ascending. */
function turnBoundaries(snapshot: ChatSnapshotLike): readonly TurnBoundary[] {
  const cached = boundariesBySnapshot.get(snapshot)
  if (cached !== undefined) return cached
  const byTurn = new Map<number, TurnBoundary>()
  for (const node of snapshot.nodes.values()) {
    if (node.kind !== 'turn-tail') continue
    const data = node.data as TurnTailDataLike
    if (typeof data.turn !== 'number' || typeof data.time !== 'number') continue
    byTurn.set(data.turn, { turn: data.turn, end: data.time })
  }
  const sorted = [...byTurn.values()].sort((a, b) => a.end - b.end)
  boundariesBySnapshot.set(snapshot, sorted)
  return sorted
}

/**
 * Attribute each auxiliary call to the earliest completed Turn whose end is at
 * or after the call start. A title call starts inside its triggering Turn, so
 * this keeps it on that Turn even if it settles after the reply does.
 */
function auxiliaryCallsForTurn(
  records: readonly AuxiliaryUsageRecord[] | undefined,
  snapshot: ChatSnapshotLike,
  sessionId: string,
  turn: number,
): readonly TurnCostAuxiliaryCall[] {
  if (records === undefined || records.length === 0) return []
  const boundaries = turnBoundaries(snapshot)
  const calls: TurnCostAuxiliaryCall[] = []
  for (const record of records) {
    if (record.sessionId !== sessionId && record.parentSession !== sessionId) continue
    const target = boundaries.find((boundary) => boundary.end >= record.startedAt)
    if (target?.turn !== turn) continue
    calls.push({
      purpose: record.purpose,
      at: record.startedAt,
      usage: {
        uncachedInputTokens: record.inputTokens,
        outputTokens: record.outputTokens,
        ...record.cacheReadTokens === undefined ? {} : { cacheReadTokens: record.cacheReadTokens },
        ...record.cacheWriteTokens === undefined ? {} : { cacheWriteTokens: record.cacheWriteTokens },
        routes: [{ provider: record.provider, model: record.model }],
      },
    })
  }
  return calls
}

interface SessionsLike {
  binding(sessionId: string): unknown | undefined
}

interface ConversationTargetsLike {
  binding(binding: unknown): { target(name: 'chat'): ChatTargetLike | undefined } | undefined
}

function resolveChatTarget(ctx: ClientContext, sessionId: string): ChatTargetLike | undefined {
  try {
    const getter = ctx as unknown as { get(name: string): unknown }
    const sessions = getter.get('sessions') as SessionsLike | undefined
    const conversations = getter.get('uiConversation') as ConversationTargetsLike | undefined
    const binding = sessions?.binding(sessionId)
    if (binding === undefined || conversations === undefined) return undefined
    return conversations.binding(binding)?.target('chat')
  } catch {
    return undefined
  }
}

function createMessageSource(
  chat: ChatTargetLike,
  messageId: string,
  sessionId: string,
): HostObservable<TurnCostFacts | undefined> {
  let foundTurn: number | undefined
  let cachedUsage: TurnUsageLike | undefined
  let cachedAt: number | undefined
  let cached: TurnCostFacts | undefined
  let combined: TurnCostFacts | undefined
  let combinedBase: TurnCostFacts | undefined
  let combinedTurn: number | undefined
  let combinedAuxRecords: readonly AuxiliaryUsageRecord[] | undefined

  const compute = (): TurnCostFacts | undefined => {
    try {
      const snapshot: ChatSnapshotLike | undefined = chat.getSnapshot()
      if (snapshot === undefined) return undefined
      let data: TurnTailDataLike | undefined
      if (foundTurn !== undefined) {
        const list = snapshot.nodes.turnDataSource(foundTurn, 'turn-tail').getSnapshot()
        data = list.find((item) => item.closing?.finalNode?.messageId === messageId)
      }
      if (data === undefined) {
        for (const node of snapshot.nodes.values()) {
          if (node.kind !== 'turn-tail') continue
          const candidate = node.data as TurnTailDataLike
          if (candidate.closing?.finalNode?.messageId !== messageId) continue
          data = candidate
          foundTurn = candidate.turn ?? node.location?.turn?.turn
          break
        }
      }
      const usage = data?.tokenUsage
      if (usage === undefined || data === undefined) {
        cachedUsage = undefined
        cachedAt = undefined
        cached = undefined
        return undefined
      }
      if (cached !== undefined && cachedUsage === usage && cachedAt === data.time) return cached
      cachedUsage = usage
      cachedAt = data.time
      cached = { usage, at: data.time }
      return cached
    } catch {
      return undefined
    }
  }

  const resolve = (): TurnCostFacts | undefined => {
    const base = compute()
    if (base === undefined || foundTurn === undefined) return undefined
    const auxRecords = auxiliaryUsageSource.getSnapshot()
    if (combined !== undefined
      && combinedBase === base
      && combinedTurn === foundTurn
      && combinedAuxRecords === auxRecords) return combined
    const snapshot = chat.getSnapshot()
    const calls = snapshot === undefined
      ? []
      : auxiliaryCallsForTurn(auxRecords, snapshot, sessionId, foundTurn)
    combined = calls.length === 0 ? base : { ...base, auxiliary: calls }
    combinedBase = base
    combinedTurn = foundTurn
    combinedAuxRecords = auxRecords
    return combined
  }

  return {
    getSnapshot: resolve,
    subscribe: (listener) => {
      const stopChat = chat.subscribe(listener)
      const stopAux = auxiliaryUsageSource.subscribe(listener)
      return () => {
        stopChat()
        stopAux()
      }
    },
  }
}

/**
 * Build the business face for one Session's assistant action entries.
 * @param ctx - Client plugin context.
 * @param sessionId - Session owning the rendered action row.
 * @returns hooks for prices and per-message usage facts.
 */
export function createTurnCostInjected(ctx: ClientContext, sessionId: string): KmtTurnCostInjected {
  const chat = resolveChatTarget(ctx, sessionId)
  const sources = new Map<string, HostObservable<TurnCostFacts | undefined>>()
  return {
    hooks: { modelPrices: modelPriceSource },
    keyedHooks: {
      turnSpend: (messageId) => {
        const existing = sources.get(messageId)
        if (existing !== undefined) return existing
        const source: HostObservable<TurnCostFacts | undefined> = chat === undefined
          ? { getSnapshot: () => undefined, subscribe: () => () => {} }
          : createMessageSource(chat, messageId, sessionId)
        sources.set(messageId, source)
        return source
      },
    },
  }
}
