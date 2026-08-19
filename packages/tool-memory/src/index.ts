/**
 * Model-facing memory tools and auto-injection.
 *
 * Registers `memory_save`, `memory_recall`, `memory_list`, `memory_delete`,
 * and `memory_update` tools on `ctx.tools`. At the first `agent/pre-step` of
 * each session, injects relevant memories into the model context.
 *
 * @module @bydar1en/dsh-tool-memory
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-session'
import type { MemoryEntry } from '@bydar1en/dsh-memory'

// Trigger declaration merging so ctx.memory is visible.
import type {} from '@bydar1en/dsh-memory'

export const name = 'tool-memory'
export const inject = ['agents', 'tools', 'memory']

/**
 * Register the five memory tools and the auto-injection listener.
 * @param ctx - Plugin context.
 */
export function apply(ctx: Context): void {
  const memorySave = defineTool({
    name: 'memory_save',
    description: 'Save a memory for later recall. Use this to remember facts, user preferences, decisions, or any useful information that should persist across sessions.',
    parameters: {
      content: { type: 'string', required: true, description: 'The memory content to store. Write in natural language — a concise, self-contained fact or note.' },
      tags: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional tags to categorize the memory (e.g. ["preference", "project-x"]).',
      },
      metadata: {
        type: 'json',
        description: 'Optional structured metadata as a JSON object.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          content: { type: 'string', required: true },
          tags: { type: 'array', required: true, items: { type: 'string' } },
          createdAt: { type: 'number', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `Memory saved: ${value.id}\n${value.content}` }],
    },
    async execute(args) {
      const entry = ctx.memory.save({
        content: args.content as string,
        tags: args.tags as string[] | undefined,
        metadata: args.metadata as Record<string, unknown> | undefined,
      })
      return { id: entry.id, content: entry.content, tags: entry.tags, createdAt: entry.createdAt }
    },
    presentCall(args) {
      return { card: 'generic', title: 'Save memory', kind: 'other', rawInput: args.content as string }
    },
  })

  const memoryRecall = defineTool({
    name: 'memory_recall',
    description: 'Recall memories matching a query. Searches the memory store for relevant entries and returns them sorted by recency.',
    parameters: {
      query: { type: 'string', required: true, description: 'Search query to find relevant memories.' },
      limit: { type: 'integer', description: 'Maximum number of results (default 10).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          results: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                content: { type: 'string', required: true },
                tags: { type: 'array', required: true, items: { type: 'string' } },
                createdAt: { type: 'number', required: true },
                updatedAt: { type: 'number', required: true },
              },
            },
          },
          count: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => {
        const lines = [`Found ${value.count} memories:`]
        for (const entry of value.results) {
          lines.push(`- [${entry.id}] ${entry.content}`)
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args) {
      const results = ctx.memory.recall(args.query as string, { limit: args.limit as number | undefined })
      return {
        results: results.map((e: MemoryEntry) => ({ id: e.id, content: e.content, tags: e.tags, createdAt: e.createdAt, updatedAt: e.updatedAt })),
        count: results.length,
      }
    },
    presentCall(args) {
      return { card: 'generic', title: 'Recall memories', kind: 'read', rawInput: args.query as string }
    },
  })

  const memoryList = defineTool({
    name: 'memory_list',
    description: 'List all stored memories, optionally filtered by tags.',
    parameters: {
      tags: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional tags to filter by (any match).',
      },
      limit: { type: 'integer', description: 'Maximum number of results (default 50).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          results: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                content: { type: 'string', required: true },
                tags: { type: 'array', required: true, items: { type: 'string' } },
                createdAt: { type: 'number', required: true },
                updatedAt: { type: 'number', required: true },
              },
            },
          },
          count: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => {
        if (value.count === 0) return [{ type: 'text', text: 'No memories stored.' }]
        const lines = [`${value.count} memories:`]
        for (const entry of value.results) {
          const tagList = entry.tags as string[]
          const tags = tagList.length > 0 ? ` [${tagList.join(', ')}]` : ''
          lines.push(`- [${entry.id}]${tags} ${entry.content}`)
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args) {
      const results = ctx.memory.list({ tags: args.tags as string[] | undefined, limit: args.limit as number | undefined })
      return {
        results: results.map((e: MemoryEntry) => ({ id: e.id, content: e.content, tags: e.tags, createdAt: e.createdAt, updatedAt: e.updatedAt })),
        count: results.length,
      }
    },
    presentCall(args) {
      const tags = args.tags as string[] | undefined
      return { card: 'generic', title: 'List memories', kind: 'read', rawInput: tags?.join(', ') ?? 'all' }
    },
  })

  const memoryDelete = defineTool({
    name: 'memory_delete',
    description: 'Delete a memory by its id.',
    parameters: {
      id: { type: 'string', required: true, description: 'The id of the memory to delete.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          deleted: { type: 'boolean', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.deleted ? 'Memory deleted.' : 'Memory not found.' }],
    },
    async execute(args) {
      return { deleted: ctx.memory.delete(args.id as string) }
    },
    presentCall(args) {
      return { card: 'generic', title: 'Delete memory', kind: 'other', rawInput: args.id as string }
    },
  })

  const memoryUpdate = defineTool({
    name: 'memory_update',
    description: 'Update an existing memory. Provide the id and any fields to change.',
    parameters: {
      id: { type: 'string', required: true, description: 'The id of the memory to update.' },
      content: { type: 'string', description: 'New content for the memory.' },
      tags: { type: 'array', items: { type: 'string' }, description: 'New tags for the memory.' },
      metadata: { type: 'json', description: 'New metadata for the memory.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          content: { type: 'string', required: true },
          tags: { type: 'array', required: true, items: { type: 'string' } },
          updatedAt: { type: 'number', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `Memory updated: ${value.id}\n${value.content}` }],
    },
    async execute(args) {
      const entry = ctx.memory.update(args.id as string, {
        content: args.content as string | undefined,
        tags: args.tags as string[] | undefined,
        metadata: args.metadata as Record<string, unknown> | undefined,
      })
      if (entry === undefined) throw new Error(`memory "${args.id}" not found`)
      return { id: entry.id, content: entry.content, tags: entry.tags, updatedAt: entry.updatedAt }
    },
    presentCall(args) {
      return { card: 'generic', title: 'Update memory', kind: 'other', rawInput: args.id as string }
    },
  })

  ctx.tools.register(memorySave)
  ctx.tools.register(memoryRecall)
  ctx.tools.register(memoryList)
  ctx.tools.register(memoryDelete)
  ctx.tools.register(memoryUpdate)

  // Auto-inject relevant memories at the first pre-step of each session.
  // Only injects once per session; the injection is a durable user message
  // so it stays in the log and participates in compaction.
  const injectedSessions = new Set<string>()

  ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
    const decision = await next()
    if (decision.kind === 'reject') return decision

    const sessionId = agent.session.id
    if (injectedSessions.has(sessionId)) return decision
    injectedSessions.add(sessionId)

    signal.throwIfAborted()

    const memories = ctx.memory.list({ limit: 20 })
    if (memories.length === 0) return decision

    const injection: UserMessage = createUserMessage({
      content: [{
        type: 'text',
        text: renderMemoryInjection(memories.map((e: MemoryEntry) => ({ id: e.id, content: e.content, tags: e.tags }))),
      }],
      source: { kind: 'memory-injection', form: 'context' },
    })

    return { kind: 'enter', messages: [...decision.messages, injection] }
  })
}

/**
 * Render the memory injection block for the model.
 * @param memories - Memories to inject.
 * @returns the model-facing text.
 */
function renderMemoryInjection(memories: { id: string; content: string; tags: string[] }[]): string {
  const lines = [
    '<system-reminder>',
    'The following memories from previous sessions may be relevant:',
    '',
    '<memories>',
  ]
  for (const mem of memories) {
    const tags = mem.tags.length > 0 ? ` [${mem.tags.join(', ')}]` : ''
    lines.push(`- ${mem.content}${tags}`)
  }
  lines.push(
    '</memories>',
    '',
    'Use these memories to inform your responses. You can manage memories with the memory_save, memory_recall, memory_list, memory_delete, and memory_update tools.',
    '</system-reminder>',
  )
  return lines.join('\n')
}

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'memory-injection': { kind: 'memory-injection'; form: 'context' }
  }
}