/**
 * Agent memory registry.
 *
 * This package owns the Service Definition role of the memory capability seam.
 * The registry keeps an in-memory store of cross-session memories; a local
 * provider such as `@bydar1en/dsh-memory-local` adds persistence through the
 * storage hub. Consumers such as `@bydar1en/dsh-tool-memory` expose
 * model-facing tools and auto-injection.
 *
 * @module @bydar1en/dsh-memory
 */

import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type Schema from '@deepseek-ai/schemastery'

/** A single memory entry. */
export interface MemoryEntry {
  /** Unique identifier. */
  readonly id: string
  /** Free-text memory content. */
  content: string
  /** Optional tags for categorization. */
  tags: string[]
  /** Optional structured metadata. */
  metadata: Record<string, unknown>
  /** Creation timestamp (milliseconds since epoch). */
  readonly createdAt: number
  /** Last-update timestamp (milliseconds since epoch). */
  updatedAt: number
}

/** Input for creating a new memory. */
export interface MemorySaveInput {
  /** Free-text memory content. */
  content: string
  /** Optional tags. */
  tags?: string[] | undefined
  /** Optional structured metadata. */
  metadata?: Record<string, unknown> | undefined
}

/** Input for updating an existing memory. */
export interface MemoryUpdatePatch {
  /** Replacement content. */
  content?: string | undefined
  /** Replacement tags. */
  tags?: string[] | undefined
  /** Replacement metadata. */
  metadata?: Record<string, unknown> | undefined
}

/** Options for recalling memories. */
export interface MemoryRecallOptions {
  /** Maximum number of results. */
  limit?: number | undefined
}

/** Options for listing memories. */
export interface MemoryListOptions {
  /** Filter by tags (any match). */
  tags?: string[] | undefined
  /** Maximum number of results. */
  limit?: number | undefined
}

/** Memory registry configuration. */
export interface Config {
  /** Maximum number of memories to retain. */
  maxMemories?: number
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    memory: MemoryRegistry
  }

  interface Events {
    /**
     * Emitted after a memory is created, updated, or deleted.
     * @mode emit
     */
    'memory/changed'(change: MemoryChange): void
  }
}

/** Change descriptor for `memory/changed`. */
export interface MemoryChange {
  /** Operation: put when created or updated, deleted when removed. */
  operation: 'put' | 'deleted'
  /** The entry id. Always present. */
  id: string
  /** The entry after the change (present on put, absent on delete). */
  entry?: MemoryEntry
}

/**
 * Generate a unique memory id.
 * @returns a random id string.
 */
function generateId(): string {
  return `mem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

const DEFAULT_MAX_MEMORIES = 10000

/**
 * In-memory registry of cross-session memories. Keeps every entry in an
 * authoritative Map; a local provider folds persistence underneath.
 */
export class MemoryRegistry extends Service {
  static Config: Schema<Config> = z.object({
    maxMemories: z.number().default(DEFAULT_MAX_MEMORIES),
  })

  private readonly maxMemories: number
  private readonly entries = new Map<string, MemoryEntry>()

  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'memory')
    this.maxMemories = config.maxMemories ?? DEFAULT_MAX_MEMORIES
    if (!Number.isInteger(this.maxMemories) || this.maxMemories < 1) {
      throw new Error('memory: maxMemories must be a positive integer')
    }
  }

  /**
   * Save a new memory entry.
   * @param input - Content, tags, and metadata.
   * @returns the created entry.
   */
  save(input: MemorySaveInput): MemoryEntry {
    const now = Date.now()
    const entry: MemoryEntry = {
      id: generateId(),
      content: input.content,
      tags: input.tags ?? [],
      metadata: input.metadata ?? {},
      createdAt: now,
      updatedAt: now,
    }
    this.entries.set(entry.id, entry)
    this.prune()
    this.emitChanged({ operation: 'put', id: entry.id, entry })
    return entry
  }

  /**
   * Recall memories matching a query string. Searches content and tags
   * with case-insensitive substring matching.
   * @param query - Search query.
   * @param options - Optional limit.
   * @returns matching entries, most recently updated first.
   */
  recall(query: string, options: MemoryRecallOptions = {}): MemoryEntry[] {
    const limit = options.limit ?? 10
    const lower = query.toLowerCase()
    const results: MemoryEntry[] = []
    for (const entry of this.entries.values()) {
      if (results.length >= limit) break
      if (
        entry.content.toLowerCase().includes(lower)
        || entry.tags.some(tag => tag.toLowerCase().includes(lower))
      ) {
        results.push(entry)
      }
    }
    results.sort((a, b) => b.updatedAt - a.updatedAt)
    return results
  }

  /**
   * List all memories, optionally filtered by tags.
   * @param options - Optional tag filter and limit.
   * @returns matching entries, most recently updated first.
   */
  list(options: MemoryListOptions = {}): MemoryEntry[] {
    const limit = options.limit ?? 50
    const tags = options.tags
    const results: MemoryEntry[] = []
    for (const entry of this.entries.values()) {
      if (results.length >= limit) break
      if (tags !== undefined && tags.length > 0 && !tags.some(tag => entry.tags.includes(tag))) {
        continue
      }
      results.push(entry)
    }
    results.sort((a, b) => b.updatedAt - a.updatedAt)
    return results
  }

  /**
   * Delete a memory by id.
   * @param id - Memory id.
   * @returns whether the entry existed and was deleted.
   */
  delete(id: string): boolean {
    const existed = this.entries.delete(id)
    if (existed) {
      this.emitChanged({ operation: 'deleted', id })
    }
    return existed
  }

  /**
   * Update an existing memory with a partial patch.
   * @param id - Memory id.
   * @param patch - Fields to update.
   * @returns the updated entry, or `undefined` when the id was not found.
   */
  update(id: string, patch: MemoryUpdatePatch): MemoryEntry | undefined {
    const entry = this.entries.get(id)
    if (entry === undefined) return undefined
    if (patch.content !== undefined) entry.content = patch.content
    if (patch.tags !== undefined) entry.tags = patch.tags
    if (patch.metadata !== undefined) entry.metadata = patch.metadata
    entry.updatedAt = Date.now()
    this.emitChanged({ operation: 'put', id: entry.id, entry })
    return entry
  }

  /** Number of stored entries. */
  get size(): number {
    return this.entries.size
  }

  /**
   * Bulk-load entries from persistence. Used by the local provider to
   * hydrate the in-memory store on startup.
   * @param entries - Entries to load.
   */
  load(entries: MemoryEntry[]): void {
    for (const entry of entries) {
      this.entries.set(entry.id, entry)
    }
  }

  /** Evict oldest entries when over the configured limit. */
  private prune(): void {
    while (this.entries.size > this.maxMemories) {
      const oldest = [...this.entries.values()]
        .sort((a, b) => a.createdAt - b.createdAt)[0]
      if (oldest !== undefined) {
        this.entries.delete(oldest.id)
      }
    }
  }

  private emitChanged(change: MemoryChange): void {
    try {
      this.ctx.emit('memory/changed', change)
    } catch (error) {
      this.ctx.logger.warn(`memory: memory/changed listener failed: ${String(error)}`)
    }
  }
}

export default MemoryRegistry