# Memora — Cross-Session Memory for DeepSeek Harness

**English** | [中文](./README.md)

> Remembers across chats, so your agent doesn't start from zero.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

Memora adds persistent, cross-session memory to [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). Tell your agent something once — it remembers in every future session, surviving restarts, new sessions, and context compaction.

It ships as three Cordis plugins following DSH's capability-seam architecture (**Service Definition → Provider → Consumer**):

| Package | Role | What it does |
|---------|------|--------------|
| `@bydar1en/dsh-memory` | Service Definition | In-memory registry exposed as `ctx.memory` + `memory/changed` event |
| `@bydar1en/dsh-memory-local` | Provider | SQLite persistence via DSH's `storageDomain` layer |
| `@bydar1en/dsh-tool-memory` | Consumer | 5 model-facing tools + auto-injection at session start |

## Features

- **5 model-facing tools** — `memory_save`, `memory_recall`, `memory_list`, `memory_delete`, `memory_update`
- **Auto-injection** — relevant memories are injected once per session at the first agent step, as a durable message that participates in compaction
- **Persistent** — stored through DSH's storage domain (SQLite by default); survives restarts
- **Pluggable** — three standalone Cordis plugins; swap the provider or consumer independently
- **Zero-config** — sensible defaults; one optional knob (`maxMemories`)

## How it works

```
Session A: "Remember that my favorite color is blue"
    → model calls memory_save → registry → persisted to SQLite

Session B (fresh, hours later):
    → agent/pre-step → auto-injection reads stored memories
    → <system-reminder> …favorite color is blue… </system-reminder>
    → "What is my favorite color?" → "Blue."
```

Unlike context compaction (which summarizes old messages and loses detail), Memora stores **exact** facts that survive across sessions, compactions, and restarts.

## Install

Requires a working DSH installation. The standard `base` bundle already includes the required storage backend (`dsh-storage`, `dsh-storage-sqlite`, `dsh-storage-domain`).

```bash
# 1. Clone and build
git clone https://github.com/BuyudarenC/Memora-Memory4DSH.git
cd Memora-Memory4DSH
pnpm install && pnpm run build

# 2. Add as local dependencies in your DSH profile directory
cd ~/.dsh/profiles/web   # or headless, or your custom profile
pnpm add /path/to/Memora-Memory4DSH/packages/memory
pnpm add /path/to/Memora-Memory4DSH/packages/memory-local
pnpm add /path/to/Memora-Memory4DSH/packages/tool-memory
```

> `pnpm add /path/to/...` creates a `file:` dependency. To update later: `git pull`, `pnpm run build`, restart DSH.

## Configure

Add three rows to your DSH `cordis.patch.yml`:

```yaml
- insert:
    - id: memory
      name: '@bydar1en/dsh-memory'
    - id: memory-local
      name: '@bydar1en/dsh-memory-local'
    - id: tool-memory
      name: '@bydar1en/dsh-tool-memory'
```

(Or the equivalent three rows in `cordis.yml` if you manage the composition directly.)

Restart DSH.

## Verify

1. Start DSH and say: *"Remember that my favorite color is blue."*
2. The model calls `memory_save` and reports success.
3. Start a **new session** and ask: *"What is my favorite color?"*
4. The model sees the injected memory and answers correctly.

## Tools

| Tool | Description |
|------|-------------|
| `memory_save` | Save a fact/preference/decision. Accepts `content`, optional `tags`, `metadata` |
| `memory_recall` | Case-insensitive substring search over content and tags, newest first |
| `memory_list` | List all memories, optionally filtered by tags |
| `memory_update` | Patch an existing memory by id (`content` / `tags` / `metadata`) |
| `memory_delete` | Delete a memory by id |

## Config

| Key | Default | Description |
|-----|---------|-------------|
| `maxMemories` | `10000` | Registry capacity; oldest entries are evicted when exceeded |

```yaml
- id: memory
  name: '@bydar1en/dsh-memory'
  config:
    maxMemories: 5000
```

## Architecture

```
@bydar1en/dsh-memory            (Service Definition)
    ctx.memory — authoritative in-memory Map
    emits memory/changed on every put/delete
        │
        ▼
@bydar1en/dsh-memory-local      (Provider)
    opens the `memory` storage domain (SQLite)
    hydrates the registry on startup, persists every change
        │
        ▼
@bydar1en/dsh-tool-memory       (Consumer)
    registers 5 tools on ctx.tools
    injects memories once per session at agent/pre-step
```

Auto-injection detail: at the first `agent/pre-step` of each session, up to 20 memories are appended as a durable user message (source kind `memory-injection`) wrapped in `<system-reminder>` tags — it stays in the session log and participates in compaction like any other message.

### Repository layout

```
packages/
  memory/          @bydar1en/dsh-memory        — Service Definition
  memory-local/    @bydar1en/dsh-memory-local  — SQLite provider
  tool-memory/     @bydar1en/dsh-tool-memory   — tools + injection
  type-meta-stub/  private stub satisfying @deepseek-ai/dsh-type-meta
                   (mapped via pnpm workspace overrides for offline builds)
```

## Development

```bash
pnpm install        # installs deps and builds (prepare hook)
pnpm run build      # incremental build (tsc -b)
pnpm run clean      # remove build output
```

## License

[MIT](./LICENSE)
