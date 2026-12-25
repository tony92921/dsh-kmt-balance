/**
 * Type-only seams for the assistant action row and the Chat snapshot shapes
 * this plugin reads. The packaged shell carries runtime JS for these packages
 * without declarations, so mirror just the slots and fields used here.
 *
 * @module dsh-kmt-connect/client/turn-cost-seat.types
 */

import type { ReactNode } from 'react'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ModelPriceView } from '../shared/balance-rpc'
import type { TurnCostFacts, TurnCostRoute, TurnCostUsage } from '../shared/turn-cost'
import type {} from './model-price-cache'

/** One observable source shaped like the shell's HostObservable. */
export type CostObservable<T> = HostObservable<T>

/** Station token usage as exposed through ui-chat / token-meter. */
export interface TurnUsageLike extends TurnCostUsage {
  readonly outputTokens: number
  readonly routes?: readonly TurnCostRoute[] | undefined
}

/** Completed-turn Chat data needed for a cost pill. */
export interface TurnTailDataLike {
  readonly turn: number
  readonly time: number
  readonly closing?: {
    readonly finalNode?: {
      readonly messageId?: string
    }
  } | null
  readonly tokenUsage?: TurnUsageLike
}

interface ChatNodeLike {
  readonly kind: string
  readonly data: unknown
  readonly location?: {
    readonly kind: string
    readonly turn?: { readonly turn?: number }
  }
}

/** Minimal Chat snapshot slice read from `ctx.uiConversation.binding(...).target('chat')`. */
export interface ChatSnapshotLike {
  readonly nodes: {
    values(): readonly ChatNodeLike[]
    turnDataSource(turn: number, kind: string): CostObservable<readonly TurnTailDataLike[]>
  }
}

/** Session Chat target observable. */
export interface ChatTargetLike {
  getSnapshot(): ChatSnapshotLike | undefined
  subscribe(listener: () => void): () => void
}

/** Face injected into the assistant action row. */
export interface KmtTurnCostInjected {
  hooks: {
    /** Latest price catalog in page memory; undefined until first load. */
    modelPrices: CostObservable<Readonly<Record<string, ModelPriceView>> | undefined>
  }
  keyedHooks: {
    /** Usage/timing facts for the assistant message rendered at this row. */
    turnSpend: (messageId: string) => CostObservable<TurnCostFacts | undefined>
  }
}

/** Props composed by the assistant-actions slot renderer. */
export type KmtTurnCostProps =
  PropsRuntime<'conversation.chat.assistant-actions'>
  & PropsLocale<'dshKmtConnect'>
  & InjectFace<KmtTurnCostInjected>

/** Owner marker for React's unused-children convention. */
export type TurnCostChild = ReactNode

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface SlotMap {
    /** Ordered actions for one finalized assistant message, between copy and branch. */
    'conversation.chat.assistant-actions': {
      kind: 'list'
      scope: 'session'
      owner: {
        /** Durable assistant message identity. */
        messageId: string
      }
    }
  }
}
