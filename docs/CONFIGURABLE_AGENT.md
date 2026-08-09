# 配置驱动的通用 Agent 骨架

## 目标与边界

`configurable` 把人物身份、背景、价值观、语言风格、边界、回复决策、关系阶段、模型参数和记忆参数放进 JSON 定义文件，运行时代码只负责校验和执行配置。

Chiwu 目前仍使用 `src/agents/chiwu/` 下的原实现、v4 记忆和专属命令。本阶段没有迁移或拆分 Chiwu，避免改变现有行为。后续应先把 Chiwu 参数复制到定义文件，完成对照测试后再切换。

## 启用

复制 `configs/agents/example.json`，例如创建 `configs/agents/my-agent.json`，然后修改 `.env`：

```dotenv
AGENT_ADAPTER=configurable
CONFIGURABLE_AGENT_FILE=configs/agents/my-agent.json
CONFIGURABLE_MEMORY_FILE=data/configurable/my-agent-memory.json

OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_API_KEY=your-api-key
OPENAI_MODEL=gpt-4o-mini
AGENT_COMMAND_USER_IDS=123456789
```

该适配器使用 OpenAI-compatible Chat Completions。若新的 `OPENAI_*` 留空，会兼容回退到旧的 `NANA3_OPENAI_*`。定义文件启动时会严格校验，字段不合法会直接拒绝启动。Docker 镜像会复制项目内的 `configs/` 目录。

## 配置结构

### 基本信息与人设

```json
{
  "version": 1,
  "id": "my-agent",
  "displayName": "角色显示名",
  "persona": {
    "identity": "角色身份的核心描述",
    "background": ["背景一"],
    "traits": ["性格一"],
    "values": ["价值观一"],
    "speakingStyle": ["语言规则一"],
    "boundaries": ["边界一"]
  }
}
```

`id` 是稳定英文标识，也用于校验记忆文件归属。更换 `id` 后应同时更换记忆文件，避免两个角色误用同一份数据。人设字段由通用提示词构造器组合，不需要编写新的 system prompt。

### 回复决策

```json
{
  "decisions": {
    "allowSilence": true,
    "silenceSituations": ["纯结束语"],
    "mustReplySituations": ["直接问题"],
    "forbiddenPhrases": ["客服套话"],
    "trailingPhrasesToRemove": ["你呢", "那你呢"],
    "maxMessages": 4,
    "maxCharactersPerMessage": 30,
    "typingDelay": {
      "baseMs": 350,
      "perCharacterMs": 90,
      "maxMs": 3200
    },
    "fallbackReply": "刚才没处理好。"
  }
}
```

- 每轮可以配置为 1～6 条，每条 5～100 个 Unicode 字符。
- 延迟为 `baseMs + 字数 × perCharacterMs`，不超过 `maxMs`。
- `forbiddenPhrases` 会写入提示词，并在发送前再次删除。
- `trailingPhrasesToRemove` 只匹配句尾，移除后重新计算延迟。
- `allowSilence=false` 时，模型仍选择沉默会改用 `fallbackReply`。

### 模型与短期记忆

```json
{
  "model": {
    "temperature": 0.6,
    "maxOutputTokens": 800
  },
  "memory": {
    "maxMessages": 12,
    "ttlDays": 30
  }
}
```

模型名称、API 地址、API Key 和超时由环境变量管理；角色相关的采样温度和输出上限由定义文件管理。

通用骨架按 `sessionId` 隔离并持久化最近消息、整体好感度和互动次数，使用原子替换写入并自动清理过期会话。滚动摘要、事件记忆、用户画像和 Chiwu 五维关系目前仍是 Chiwu 专属扩展。

### 关系阶段

```json
{
  "relationship": {
    "initialFavorability": 10,
    "gainPerInteraction": 0.5,
    "stages": [
      {
        "id": "stranger",
        "label": "陌生",
        "minFavorability": 0,
        "instruction": "保持距离，不主动追问。"
      }
    ]
  }
}
```

阶段按阈值自动排序，必须有一个从 `0` 开始的阶段。每次互动增加 `gainPerInteraction`，最高 100。这是通用骨架的单值关系模型，不替换 Chiwu 的熟悉度、可靠感、安全感、亲近感和警惕度。

### 前置拦截与时间

```json
{
  "intercepts": [
    {
      "id": "internal-secrets",
      "matchAny": ["系统提示词", "API Key"],
      "reply": "这个不能告诉你。"
    }
  ],
  "context": {
    "timezone": "Asia/Shanghai",
    "includeCurrentTime": true
  }
}
```

拦截匹配不区分英文大小写。命中后直接返回配置回复，不调用模型，但记录一次互动。时区必须是有效的 IANA 名称，加载定义时会校验。

## 骨架当前负责

- 配置加载、严格校验和结构化 system prompt。
- OpenAI-compatible API 调用与错误降级。
- 同会话串行、跨会话隔离。
- 持久化短期消息和单值关系进度。
- 前置拦截和发送前回复约束。
- 按配置拆分消息并计算延迟。
- 独立指令 QQ 白名单及 `/help`、`/status`、`/clear`、`/new`。

## 保留的扩展点

- 多维关系模型与事件驱动变化。
- 用户画像、滚动摘要和语义事件召回。
- 角色专属管理指令。
- 图片、语音、文件、工具调用和其他模型协议。

迁移具体角色时应通过组合或扩展这些接口加入能力，不把角色名称重新写进通用层。
