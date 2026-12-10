import type { QueryClient } from '@tanstack/react-query'
import type { User } from '@/lib/api'

export const ME_KEY = ['me']

/** Queries that don't depend on who is signed in, so they can survive an account switch. */
const SHARED = new Set(['me', 'public', 'models'])

/**
 * Swap the signed-in user in the query cache.
 *
 * `['me']` is updated IN PLACE. Do not `qc.clear()` / remove it: the router and the layout are already
 * subscribed to that query, and a subscriber attached to a deleted query keeps its old value (still
 * "signed out") until it happens to re-render, so e.g. the index route keeps redirecting to the gallery.
 * Everything else that belongs to the previous account is dropped so none of it shows up for the next one.
 */
export function replaceSessionCache(qc: QueryClient, user: User | null) {
  qc.setQueryData(ME_KEY, user)
  qc.removeQueries({ predicate: (q) => !SHARED.has(String(q.queryKey[0])) })
  // `models` is shared, but its resolution ceiling depends on who asks: visitors don't get the 2K option
  qc.invalidateQueries({ queryKey: ['models'] })
}
