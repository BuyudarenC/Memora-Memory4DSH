# Memora — DeepSeek Harness 跨会话记忆

**中文** | [English](./README.en.md)

> 跨会话记住一切,你的 Agent 不再从零开始。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

Memora 为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)(DSH)提供持久化的跨会话记忆能力。只需告诉 Agent 一次,它在之后的每个会话中都记得——重启、新会话、上下文压缩都不会丢失。

由三个 Cordis 插件组成,遵循 DSH 的能力接缝架构(**Service Definition → Provider → Consumer**):

| 包 | 角色 | 职责 |
|----|------|------|
| `@bydar1en/dsh-memory` | Service Definition | 内存态注册表,暴露 `ctx.memory` 服务 + `memory/changed` 事件 |
| `@bydar1en/dsh-memory-local` | Provider | 通过 DSH 的 `storageDomain` 层实现 SQLite 持久化 |
| `@bydar1en/dsh-tool-memory` | Consumer | 5 个模型工具 + 会话开始时自动注入记忆 |

## 特性

- **5 个模型工具** — `memory_save`、`memory_recall`、`memory_list`、`memory_delete`、`memory_update`
- **自动注入** — 每个会话的第一步自动注入相关记忆,以持久化消息形式存在,参与上下文压缩
- **持久化** — 通过 DSH 存储域落盘(默认 SQLite),重启不丢
- **可插拔** — 三个独立的 Cordis 插件,Provider 和 Consumer 可各自替换
- **零配置** — 默认值开箱即用,仅一个可选配置项(`maxMemories`)

## 工作原理

```
会话 A:"记住我最喜欢的颜色是蓝色"
    → 模型调用 memory_save → 注册表 → 持久化到 SQLite

会话 B(几小时后的全新会话):
    → agent/pre-step → 自动注入读取已存记忆
    → <system-reminder> ……最喜欢的颜色是蓝色…… </system-reminder>
    → "我最喜欢什么颜色?" → "蓝色。"
```

与上下文压缩不同(压缩会总结旧消息、丢失细节),Memora 存储的是**精确**事实,跨会话、跨压缩、跨重启依然完整。

## 安装

需要一套可用的 DSH 环境。标准 `base` bundle 已包含所需的存储后端(`dsh-storage`、`dsh-storage-sqlite`、`dsh-storage-domain`)。

```bash
# 1. 克隆并构建
git clone https://github.com/BuyudarenC/Memora-Memory4DSH.git
cd Memora-Memory4DSH
pnpm install && pnpm run build

# 2. 在你的 DSH profile 目录中添加为本地依赖
cd ~/.dsh/profiles/web   # 或 headless,或你的自定义 profile
pnpm add /path/to/Memora-Memory4DSH/packages/memory
pnpm add /path/to/Memora-Memory4DSH/packages/memory-local
pnpm add /path/to/Memora-Memory4DSH/packages/tool-memory
```

> `pnpm add /path/to/...` 会创建 `file:` 依赖。后续更新:`git pull`、`pnpm run build`、重启 DSH。

## 配置

在 DSH 的 `cordis.patch.yml` 中添加三行:

```yaml
- insert:
    - id: memory
      name: '@bydar1en/dsh-memory'
    - id: memory-local
      name: '@bydar1en/dsh-memory-local'
    - id: tool-memory
      name: '@bydar1en/dsh-tool-memory'
```

(如果你直接管理插件组合,也可以在 `cordis.yml` 中添加等价的三行。)

重启 DSH。

## 验证

1. 启动 DSH,说:*"记住我最喜欢的颜色是蓝色。"*
2. 模型调用 `memory_save` 并返回成功。
3. 开启一个**新会话**,问:*"我最喜欢什么颜色?"*
4. 模型看到注入的记忆,正确回答。

## 工具一览

| 工具 | 说明 |
|------|------|
| `memory_save` | 保存事实/偏好/决策。接受 `content`,可选 `tags`、`metadata` |
| `memory_recall` | 对内容和标签做大小写不敏感的子串搜索,按更新时间倒序 |
| `memory_list` | 列出全部记忆,可按标签过滤 |
| `memory_update` | 按 id 局部更新(`content` / `tags` / `metadata`) |
| `memory_delete` | 按 id 删除记忆 |

## 配置项

| 键 | 默认值 | 说明 |
|----|--------|------|
| `maxMemories` | `10000` | 注册表容量;超出后淘汰最旧的条目 |

```yaml
- id: memory
  name: '@bydar1en/dsh-memory'
  config:
    maxMemories: 5000
```

## 架构

```
@bydar1en/dsh-memory            (Service Definition)
    ctx.memory — 权威内存态 Map
    每次 put/delete 触发 memory/changed 事件
        │
        ▼
@bydar1en/dsh-memory-local      (Provider)
    打开 `memory` 存储域(SQLite)
    启动时回灌注册表,持久化每次变更
        │
        ▼
@bydar1en/dsh-tool-memory       (Consumer)
    在 ctx.tools 上注册 5 个工具
    在 agent/pre-step 每会话注入一次记忆
```

自动注入细节:在每个会话的第一个 `agent/pre-step`,最多 20 条记忆会以持久化 user message(source kind 为 `memory-injection`)的形式追加,内容用 `<system-reminder>` 标签包裹——它会留在会话日志中,并像普通消息一样参与压缩。

### 仓库结构

```
packages/
  memory/          @bydar1en/dsh-memory        — Service Definition
  memory-local/    @bydar1en/dsh-memory-local  — SQLite Provider
  tool-memory/     @bydar1en/dsh-tool-memory   — 工具 + 注入
  type-meta-stub/  私有 stub,替代 @deepseek-ai/dsh-type-meta
                   (通过 pnpm workspace overrides 映射,支持离线构建)
```

## 开发

```bash
pnpm install        # 安装依赖并构建(prepare 钩子)
pnpm run build      # 增量构建(tsc -b)
pnpm run clean      # 清理构建产物
```

## 许可证

[MIT](./LICENSE)
