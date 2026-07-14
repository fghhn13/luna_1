# NapCatQQ + OneBot 11 Agent Bridge

一个安全边界优先的 QQ ↔ Agent 桥接项目。NapCatQQ 登录 QQ 小号并作为 OneBot 11 客户端；本服务接收消息、执行用户与群聊白名单策略，再调用可替换的 Agent。

开发新的 agent 适配器请参阅 [`docs/ADDING_AGENT.md`](docs/ADDING_AGENT.md)。

## 功能

- OneBot 11 反向 WebSocket 接入，支持 Token 校验。
- 私聊用户白名单、群聊白名单及群聊 `@机器人` 限制。
- `mock`、Chiwu、Nana_3-compatible 和通用 HTTP 四种 Agent 适配器。
- QQ 连续短消息按会话缓冲，减少抢答和重复 API 请求。
- Chiwu 支持真人化分条发送、按情景沉默、关系阶段和持久化记忆。
- 用户画像、滚动摘要、带期限事件记忆及按相关性有限召回。
- 管理指令使用独立 QQ 白名单，普通聊天用户不能查看或修改状态。
- `.env`、QQ 登录数据、API 密钥和聊天记忆默认排除在 Git 之外。

## 架构

```text
QQ 用户
  ↓
NapCatQQ（QQ 小号）
  ↓ OneBot 11 反向 WebSocket
Bridge（鉴权、缓冲、会话隔离）
  ↓
Agent Adapter（mock / chiwu / nana3 / http）
```

提供 `mock`、独立角色实现 `chiwu`、与 Nana_3 共用环境变量的 `nana3` 适配器，以及通用 `http` 适配器。HTTP agent 接收：

```json
{"text":"你好","sessionId":"private:123","userId":"123"}
```

并返回：

```json
{"reply":"你好，有什么可以帮你？"}
```

## 环境要求

- Node.js 20 或更高版本，推荐 Node.js 22。
- npm。
- NapCatQQ；也可以通过项目内的 Docker Compose 启动。
- 使用真实模型时，需要 OpenAI-compatible 或 Gemini API 配置。

## 快速开始

1. 复制示例配置：

   ```powershell
   Copy-Item .env.example .env
   ```

2. 修改 `.env`，至少设置以下内容：

   ```dotenv
   ONEBOT_ACCESS_TOKEN=替换为至少16位的随机Token
   ALLOWED_USER_IDS=允许聊天的QQ号
   CHIWU_COMMAND_USER_IDS=允许使用指令的QQ号
   AGENT_ADAPTER=mock
   ```

   多个 QQ 号使用英文逗号分隔。不要把真实 `.env` 提交到 Git。

3. 安装并启动桥接服务：

   ```powershell
   npm.cmd install
   npm.cmd run dev
   ```

4. 在 NapCat WebUI 的“网络配置”中新建 **WebSocket 客户端**：
   - URL：`ws://127.0.0.1:16700/onebot/v11/ws`
   - Token：与 `.env` 的 `ONEBOT_ACCESS_TOKEN` 完全一致
   - 消息格式：数组
5. 用白名单中的 QQ 给小号发消息。`AGENT_ADAPTER=mock` 时会收到链路回显。

## Docker 启动

复制并修改 `.env` 后运行 `docker compose up -d --build`。WebUI 默认仅映射到本机：`http://127.0.0.1:6099/webui`。容器内配置 NapCat 的反向 WS 地址时使用：

`ws://bridge:16700/onebot/v11/ws`

首次登录和 WebUI 密码请以 NapCat 容器日志及当前官方文档为准。

## 接入真实 agent

### Chiwu

Chiwu 是基于现有 OpenAI-compatible 配置实现的独立 QQ 文本 agent，支持持久化会话记忆、同会话串行处理、安全错误提示和 `/clear`、`/new`、`/help`、`/status`、`/memory`、`/favor`、`/profile-edit`。内置 [`human-chat` 插件](docs/chiwu/HUMAN_CHAT_PLUGIN.md)，可按情景沉默，或将回复拆成 1–6 条、每条不超过 30 字，并根据字数延迟发送。启用方式：

```dotenv
AGENT_ADAPTER=chiwu
```

详细设计与实施状态见 [`docs/chiwu/PLAN.md`](docs/chiwu/PLAN.md)。

默认记忆配置：

```dotenv
CHIWU_MEMORY_FILE=data/chiwu/memory.json
CHIWU_MEMORY_MAX_MESSAGES=12
CHIWU_MEMORY_TTL_DAYS=30
CHIWU_COMMAND_USER_IDS=123456789
```

记忆按私聊或“群 + 用户”隔离，重启后恢复，30 天没有更新会过期。超出最近消息上限的旧对话会形成滚动摘要；私聊还会保存带期限的事件，并在每轮最多召回 4 条相关事件，不额外发起 API 请求。`/clear` 和 `/new` 会从内存及磁盘永久删除当前会话。记忆文件包含聊天明文，`data/` 已被 Git 忽略，请不要公开或同步该目录。

只有 `CHIWU_COMMAND_USER_IDS` 中的 QQ 号可以使用斜杠指令，多个号码用英文逗号分隔。未配置时，仅当 `ALLOWED_USER_IDS` 恰好只有一个 QQ 号，才自动把该号码作为指令管理员；有多个聊天用户时默认无人拥有指令权限。

管理员可以用 `/favor` 查看整体好感度，用 `/favor 60` 直接设置，用 `/favor +10` 或 `/favor -10` 增减，也可以使用 `/favor QQ号 60` 调整指定私聊对象。好感度范围为 0～100，修改后会持久化且不调用模型。

管理员可以用 `/profile-edit` 查看和编辑用户画像，支持 `add`、`set`、`remove`、`clear`，并可在子命令前添加目标 QQ 号。手动画像仍会执行类别、长度和敏感信息校验。

常用指令：

| 指令 | 作用 |
| --- | --- |
| `/help` | 查看可用能力 |
| `/status` | 查看模型、近期记忆和关系阶段 |
| `/favor` | 查看或调整当前、指定 QQ 的整体好感度 |
| `/profile` | 查看当前私聊用户画像 |
| `/profile-edit` | 添加、修改、删除或清空用户画像 |
| `/memory` | 查看滚动摘要与事件记忆 |
| `/forget-profile` | 只清除用户画像 |
| `/forget-memory` | 只清除摘要和事件记忆 |
| `/clear`、`/new` | 清除当前会话全部记忆 |

Chiwu 运行时会注入迟雾的基础经历、兴趣、价值观和回复边界，并为每个对象维护独立的熟悉度、可靠感、安全感、亲近感、警惕度、互动次数和关系阶段。关系初始值采用高警惕、低熟悉设定；普通聊天只缓慢增加熟悉度，不会自动增加信任或亲近感。系统也会注入 Asia/Shanghai 的现实时间，让早晨、晚上和深夜的表达有所区别。

私聊中还会保存少量低风险用户画像，区分明确事实与轻度推测；群聊不读取或写入画像及个人事件。使用 `/profile` 查看画像，使用 `/memory` 查看摘要和事件；`/forget-profile` 与 `/forget-memory` 可以分别清除。QQ 连续短消息由每会话独立缓冲聚合，默认停顿 1.8 秒或最长 6 秒后作为一轮处理。详细说明见 [`docs/chiwu/USER_PROFILE_AND_BUFFER.md`](docs/chiwu/USER_PROFILE_AND_BUFFER.md) 和 [`docs/chiwu/LONG_TERM_MEMORY.md`](docs/chiwu/LONG_TERM_MEMORY.md)。

### Nana_3 GPT / Gemini API

将 Nana_3 的 `.env` 复制为本项目的 `.env.agent`，并在 `.env` 中设置：

```dotenv
AGENT_ADAPTER=nana3
```

当 `NANA3_LLM=openai_compat` 时，服务读取 `NANA3_OPENAI_BASE_URL`、`NANA3_OPENAI_API_KEY` 和 `NANA3_OPENAI_MODEL`，调用 `/chat/completions`。也保留 Gemini 配置支持。每个私聊或群聊用户使用独立的短期内存，进程重启后清空。

### 通用 HTTP agent

将 `.env` 改为：

```dotenv
AGENT_ADAPTER=http
AGENT_HTTP_URL=http://127.0.0.1:8787/chat
AGENT_HTTP_BEARER_TOKEN=your-secret
```

当前 HTTP 契约刻意保持简单；确定你的 agent 类型后，可新增专用适配器（如 ACP、OpenAI Responses API 或本地进程），无需改动 OneBot 层。

## 当前消息范围

- 支持 QQ 文本消息。
- 图片、语音、文件和视频目前不会传给模型。
- 纯图片消息会被忽略；图片附带文字时，只处理文字部分。
- Agent 不具备网页浏览、命令执行或本机文件操作能力。

## 项目结构

```text
src/
  agents/chiwu/       Chiwu 人设、关系、画像和记忆
  plugins/human-chat/ 真人化回复规划
  agent.ts            Agent 适配器创建入口
  index.ts            OneBot WebSocket 与消息投递
docs/
  ADDING_AGENT.md      新增 Agent 指南
  chiwu/               Chiwu 设计与行为说明
test/                  Node.js 测试
data/                  本地 QQ 数据和记忆，不提交 Git
```

## 开发验证

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

## 安全说明

- 私聊必须同时命中 `ALLOWED_USER_IDS`；群聊还必须命中 `ALLOWED_GROUP_IDS`，默认要求 `@机器人`。
- 不要提交 `.env`、QQ 登录数据或 Token；这些路径已加入 `.gitignore`。
- WebUI 和桥接端口默认只映射到 `127.0.0.1`，不要直接暴露到公网。
- QQ 机器人及非官方协议存在账号风控风险，请使用小号、低频测试，并遵守平台规则。
