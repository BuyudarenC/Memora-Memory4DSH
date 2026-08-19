/**
 * Local persistence provider for the memory registry.
 *
 * Uses the storage domain layer to persist memories across process restarts.
 * On startup, opens the `memory` domain and loads every stored entry into the
 * in-memory registry. Listens to `memory/changed` and writes each change
 * through the domain's write chain.
 *
 * @module @bydar1en/dsh-memory-local
 */

import type { Context } from '@deepseek-ai/cordis'
import type { MemoryEntry } from '@bydar1en/dsh-memory'
import { z } from 'zod'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'

/** Zod schema for a single memory entry. */
const memoryEntrySchema = z.object({
  id: z.string(),
  content: z.string(),
  tags: z.array(z.string()),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.number(),
  updatedAt: z.number(),
})

/** Domain spec for the memory domain. */
const memoryDomain = defineDomain({
  name: 'memory',
  version: 1,
  tables: {
    memories: domainTable<string, MemoryEntry>(memoryEntrySchema),
  },
})

/** Cordis plugin name. */
export const name = 'memory-local'
/** The memory registry and domain facility must be present. */
export const inject = ['memory', 'storageDomain']

/**
 * Mount the persistence provider: open the memory domain, load stored entries,
 * and persist every change.
 * @param ctx - Plugin context.
 */
export function apply(ctx: Context): void {
  let disposed = false
  let domainHandle: Awaited<ReturnType<typeof ctx.storageDomain.open<typeof memoryDomain>>> | undefined

  void start()

  async function start(): Promise<void> {
    try {
      const domain = await ctx.storageDomain.open(memoryDomain)
      if (disposed) {
        await domain.close()
        return
      }
      domainHandle = domain

      // Load stored entries into the in-memory registry.
      const table = domain.table('memories')
      const entries: MemoryEntry[] = []
      for (const [, entry] of table.entries()) {
        entries.push(entry)
      }
      ctx.memory.load(entries)

      // Persist every change.
      ctx.on('memory/changed', (change) => {
        if (disposed) return
        if (change.operation === 'put' && change.entry !== undefined) {
          void table.put(change.entry.id, change.entry)
        } else if (change.operation === 'deleted') {
          void table.delete(change.id)
        }
      })
    } catch (error) {
      ctx.logger.warn(`memory-local: failed to open memory domain: ${String(error)}`)
    }
  }

  ctx.effect(() => () => {
    disposed = true
    if (domainHandle !== undefined) {
      void domainHandle.close()
    }
  })
}