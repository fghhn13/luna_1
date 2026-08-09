# 添加新的 Agent

如果新 Agent 只需要自定义人设、回复规则、发送参数、基础关系阶段和短期记忆，优先使用 [`CONFIGURABLE_AGENT.md`](CONFIGURABLE_AGENT.md) 中的配置驱动骨架，不需要新增 TypeScript 适配器。本文件适用于需要新协议、工具调用、专属记忆或其他自定义代码的 Agent。

本文说明如何为本项目新增 agent 适配器。OneBot 连接、QQ 权限校验和消息发送由桥接层统一处理；新 agent 只需要接收标准请求并返回一段文本。

## 1. Agent 接口

接口定义在 `src/types.ts`：

```ts
export interface AgentRequest {
  text: string;
  sessionId: string;
  userId: string;
  groupId?: string;
}

export interface AgentAdapter {
  reply(request: AgentRequest): Promise<string>;
}
```

字段说明：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `text` | `string` | 从 OneBot 消息中提取的纯文本 |
| `sessionId` | `string` | 已隔离的会话标识，可作为上下文或记忆键 |
| `userId` | `string` | 发送者 QQ 号 |
| `groupId` | `string \| undefined` | 群聊的群号；私聊时为空 |

`reply()` 必须返回非空字符串。桥接层会自动判断私聊或群聊，并通过 OneBot 11 将字符串发送回原会话。

会话 ID 约定：

```text
私聊：private:<userId>
群聊：group:<groupId>:user:<userId>
```

## 2. 新建适配器

可以在 `src/agent.ts` 中直接添加，也可以在适配器变复杂后拆分到 `src/agents/`。

最小示例：

```ts
class ExampleAgent implements AgentAdapter {
  async reply(request: AgentRequest): Promise<string> {
    return `收到：${request.text}`;
  }
}
```

调用远程 HTTP API 的示例：

```ts
class ExampleHttpAgent implements AgentAdapter {
  constructor(private readonly config: Config) {}

  async reply(request: AgentRequest): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.config.AGENT_TIMEOUT_MS
    );

    try {
      const response = await fetch(this.config.EXAMPLE_AGENT_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.config.EXAMPLE_AGENT_TOKEN}`
        },
        body: JSON.stringify(request),
        signal: controller.signal
      });

      if (!response.ok) {
        throw new Error(`Example agent returned HTTP ${response.status}`);
      }

      const data = (await response.json()) as { reply?: unknown };
      if (typeof data.reply !== "string" || !data.reply.trim()) {
        throw new Error("Example agent returned an empty reply");
      }

      return data.reply.trim();
    } finally {
      clearTimeout(timeout);
    }
  }
}
```

## 3. 添加配置

在 `src/config.ts` 的 Zod schema 中声明配置，不要直接在业务代码中散落读取 `process.env`：

```ts
AGENT_ADAPTER: z.enum([
  "mock",
  "nana3",
  "http",
  "example"
]).default("mock"),

EXAMPLE_AGENT_URL: z.string().url(),
EXAMPLE_AGENT_TOKEN: z.string().min(1)
```

同时在 `.env.example` 添加不含真实密钥的模板：

```dotenv
EXAMPLE_AGENT_URL=https://example.com/api/chat
EXAMPLE_AGENT_TOKEN=
```

真实 Token 只应写入 `.env` 或已被 `.gitignore` 排除的专用环境文件，禁止提交到 Git。

## 4. 注册适配器

在 `src/agent.ts` 的 `createAgent()` 中加入分支：

```ts
export function createAgent(config: Config): AgentAdapter {
  if (config.AGENT_ADAPTER === "example") {
    return new ExampleHttpAgent(config);
  }
  if (config.AGENT_ADAPTER === "nana3") return new Nana3Agent(config);
  if (config.AGENT_ADAPTER === "http") return new HttpAgent(config);
  return new MockAgent();
}
```

然后在本地 `.env` 中启用：

```dotenv
AGENT_ADAPTER=example
```

修改环境变量后需要重启 bridge。

## 5. 上下文和记忆

如果 agent 需要多轮对话，可以使用 `request.sessionId` 作为键：

```ts
private readonly histories = new Map<string, Message[]>();
```

建议遵守以下限制：

- 为每个会话设置最大消息数或最大 Token 数。
- 不要把不同 `sessionId` 的历史混合。
- 默认只保存在内存中，避免无意持久化 QQ 对话。
- 如果需要持久化，应增加过期时间、删除机制和明确的数据目录。
- 群聊使用“群号 + 用户 QQ”隔离，不能只按群号保存上下文。

## 6. 错误处理

适配器应：

- 为所有外部请求设置超时。
- 对非 2xx 状态码抛出包含状态码的错误。
- 校验响应结构和回复是否为空。
- 不在错误信息或日志中输出 API Key、完整请求头或敏感响应。
- 使用 `finally` 释放计时器和其他资源。

当前桥接层会捕获适配器异常并写入日志，避免进程退出。若要向 QQ 返回错误提示，应使用不包含上游响应细节的固定文案。

## 7. 能力与安全边界

新增 agent 不会自动获得以下能力：

- 读取或修改本机文件。
- 执行终端命令。
- 调用浏览器、Codex、插件或数据库。
- 主动向任意 QQ 用户发送消息。
- 绕过 `ALLOWED_USER_IDS`、`ALLOWED_GROUP_IDS` 和群聊 @ 校验。

如果新 agent 需要工具调用，应为每项工具建立明确的参数 schema、允许列表和超时，并在执行有副作用的操作前设计额外确认机制。不要直接把模型生成的文本传给 shell 执行。

## 8. 测试和验证

至少为新适配器覆盖：

1. 正常响应。
2. API 超时。
3. 非 2xx 响应。
4. 响应结构错误或空回复。
5. 两个 `sessionId` 的上下文不会混合。
6. 密钥缺失时启动失败并给出明确错误。

完成后运行：

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

最后启动 bridge：

```powershell
npm.cmd run dev
```

等待日志出现：

```text
bridge listening
NapCat OneBot connection established
```

再使用白名单 QQ 进行真实消息测试。

## 9. 提交前检查

- `.env`、`.env.agent` 和其他密钥文件未进入 Git。
- `.env.example` 只包含占位值。
- 新增配置已经通过 Zod 校验。
- API 请求有超时和响应校验。
- agent 只返回文本，不直接操作 OneBot WebSocket。
- 权限过滤仍由 `src/policy.ts` 统一负责。
- 类型检查、测试和构建全部通过。
