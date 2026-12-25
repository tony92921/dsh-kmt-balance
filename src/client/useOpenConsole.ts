/**
 * Open the Kuaimitu console, shared by both seats.
 *
 * A browser that refuses to launch is never worth replacing numbers with an
 * error card, so the failure is swallowed and the refresh button stays the
 * retry path — the same policy the sidebar card always had.
 *
 * @module dsh-kmt-connect/client/useOpenConsole
 */

import { useCallback } from 'react'
import type { BalanceRemote } from '../shared/balance-rpc'

/**
 * Bind the console-opening action to one Remote face.
 * @param remote - the injected Remote face, or undefined before binding.
 * @returns a zero-argument callback that asks the Host to open the console.
 */
export function useOpenConsole(remote: BalanceRemote | undefined): () => Promise<void> {
  return useCallback(async (): Promise<void> => {
    if (remote === undefined) return
    try {
      await remote.openConsole()
    } catch {
      // See the module note: a refused browser launch is not a card error.
    }
  }, [remote])
}
