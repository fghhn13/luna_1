# NapCatQQ + OneBot 11 Agent Bridge

一个安全边界优先的 QQ ↔ Agent 桥接项目。NapCatQQ 登录 QQ 小号并作为 OneBot 11 客户端；本服务接收消息、执行用户与群聊白名单策略，再调用可替换的 Agent。

开发新的 agent 适配器请参阅 [`docs/ADDING_AGENT.md`](docs/ADDING_AGENT.md)。

## 功能

- OneBot 11 反向 WebSocket 接入，支持 Token 校验。
- 私聊用户白名单、群聊白名单及群聊 `@机器人` 限制。
- `mock`、配置驱动骨架、Chiwu、Elena、Nana_3-compatible 和通用 HTTP 等 Agent 适配器。
- QQ 连续短消息按会话缓冲，减少抢答和重复 API 请求。
- Chiwu / Elena 支持真人化分条发送、按情景沉默、关系阶段和持久化记忆。
- Elena 支持图片与表情包 Vision 识别（需多模态模型）。
- 用户画像、滚动摘要、带期限事件记忆及按相关性有限召回。
- 管理指令使用独立 QQ 白名单，普通聊天用户不能查看或修改状态。
- Windows 快捷启动脚本：一键起 NapCat + bridge，未登录时自动打开 WebUI 并打印 Token。
- `.env`、QQ 登录数据、API 密钥和聊天记忆默认排除在 Git 之外。

## 架构

```text
QQ 用户
  ↓
NapCatQQ（QQ 小号）
  ↓ OneBot 11 反向 WebSocket
Bridge（鉴权、缓冲、会话隔离、图片提取）
  ↓
Agent Adapter（mock / configurable / chiwu / elena / nana3 / http）
```

HTTP agent 接收：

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
- Elena Vision 需要支持看图的模型（如 `gpt-4o-mini`）。

## 快捷启动（推荐）

Windows 下可直接双击根目录的 [`start.bat`](start.bat)，或在项目根目录执行：

```powershell
.\start.bat
```

默认行为：

1. `docker compose up -d napcat`（可用 `-NoNapCat` / `-BridgeOnly` 跳过）。
2. 检查 NapCat 是否已登录且在线；若未登录，打开 `http://127.0.0.1:6099/webui/web_login`，并打印 WebUI Token（来自 `data/napcat/config/webui.json`）。
3. 在新终端前台运行 `npm.cmd run dev`，便于直接看 bridge 日志。

其他参数：

| 参数 | 作用 |
| --- | --- |
| `-NoNapCat` / `-BridgeOnly` | 只启动 bridge |
| `-Detached` | NapCat 后台；bridge 再开一个窗口 |

也可直接运行 [`start.ps1`](start.ps1)。首次若无 `.env`，脚本会从 `.env.example` 复制一份。

本机跑 bridge、NapCat 在 Docker 时，WebSocket 客户端 URL 使用：

`ws://host.docker.internal:16700/onebot/v11/ws`

## 快速开始（手动）

1. 复制示例配置：

   ```powershell
   Copy-Item .env.example .env
   ```

2. 修改 `.env`，至少设置以下内容：

   ```dotenv
   ONEBOT_ACCESS_TOKEN=替换为至少16位的随机Token
   ALLOWED_USER_IDS=允许聊天的QQ号
   AGENT_COMMAND_USER_IDS=允许使用指令的QQ号
   AGENT_ADAPTER=mock
   ```

   多个 QQ 号使用英文逗号分隔。不要把真实 `.env` 提交到 Git。

3. 安装并启动桥接服务：

   ```powershell
   npm.cmd install
   npm.cmd run dev
   ```

4. 在 NapCat WebUI 的“网络配置”中新建 **WebSocket 客户端**：
   - 本机双端：`ws://127.0.0.1:16700/onebot/v11/ws`
   - NapCat 在容器、bridge 在本机：`ws://host.docker.internal:16700/onebot/v11/ws`
   - Token：与 `.env` 的 `ONEBOT_ACCESS_TOKEN` 完全一致
   - 消息格式：数组
5. 用白名单中的 QQ 给小号发消息。`AGENT_ADAPTER=mock` 时会收到链路回显。

## Docker 启动

复制并修改 `.env` 后运行 `docker compose up -d --build`。若仅需 NapCat（bridge 本机跑）：

```powershell
docker compose up -d napcat
```

WebUI 默认仅映射到本机：`http://127.0.0.1:6099/webui`。容器内配置 NapCat 的反向 WS 地址时使用：

`ws://bridge:16700/onebot/v11/ws`

首次登录和 WebUI Token 见 `data/napcat/config/webui.json`，或运行快捷启动脚本自动打印。

## 接入真实 agent

### 配置驱动的通用骨架

不编写新 TypeScript 类也可以创建基础角色：复制并修改 [`configs/agents/example.json`](configs/agents/example.json)，然后设置：

```dotenv
AGENT_ADAPTER=configurable
CONFIGURABLE_AGENT_FILE=configs/agents/example.json
CONFIGURABLE_MEMORY_FILE=data/configurable/memory.json
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_API_KEY=your-api-key
OPENAI_MODEL=gpt-4o-mini
AGENT_COMMAND_USER_IDS=123456789
```

人设、语言风格、边界、沉默规则、分条数量、单条长度、发送延迟、模型采样参数、短期记忆和关系阶段都由 JSON 注入。Chiwu / Elena 仍使用专属实现，尚未迁移到该骨架。完整字段见 [`docs/CONFIGURABLE_AGENT.md`](docs/CONFIGURABLE_AGENT.md)。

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
AGENT_COMMAND_USER_IDS=123456789
```

记忆按私聊或“群 + 用户”隔离，重启后恢复，30 天没有更新会过期。超出最近消息上限的旧对话会形成滚动摘要；私聊还会保存带期限的事件，并在每轮最多召回 4 条相关事件，不额外发起 API 请求。`/clear` 和 `/new` 会从内存及磁盘永久删除当前会话。记忆文件包含聊天明文，`data/` 已被 Git 忽略，请不要公开或同步该目录。

只有 `AGENT_COMMAND_USER_IDS` 中的 QQ 号可以使用斜杠指令，多个号码用英文逗号分隔。旧的 `CHIWU_COMMAND_USER_IDS` 仍作为兼容回退。两者都未配置时，仅当 `ALLOWED_USER_IDS` 恰好只有一个 QQ 号，才自动把该号码作为指令管理员；有多个聊天用户时默认无人拥有指令权限。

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

### Elena

Elena 是从 Chiwu 复制的可切换角色适配器，共用同一套记忆 / 关系 / 分条发送机制，但人设与记忆文件独立。通过 `.env` 切换：

```dotenv
AGENT_ADAPTER=elena
ELENA_MEMORY_FILE=data/elena/memory.json
ELENA_MEMORY_MAX_MESSAGES=12
ELENA_MEMORY_TTL_DAYS=30
NANA3_OPENAI_BASE_URL=https://api.openai.com/v1
NANA3_OPENAI_API_KEY=your-api-key
NANA3_OPENAI_MODEL=gpt-4o-mini
```

人设写在 [`src/agents/elena/prompt.ts`](src/agents/elena/prompt.ts)。改完后重启 bridge。

#### Vision（图片 / 表情）

Elena 默认开启 Vision：从 OneBot 消息中提取 `image` / `mface` 的 URL，下载为 base64 后以多模态消息发给模型；系统表情 `face` 会转成 `[QQ表情:id]` 文本标记。纯图片消息也会进入对话。

```dotenv
VISION_ENABLED=true
VISION_MAX_IMAGES=3
VISION_FETCH_BASE64=true
VISION_FETCH_TIMEOUT_MS=15000
```

模型必须支持看图。记忆中只保存 `[图片]` 等文字占位，不长期存储图片本体。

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
- Elena 支持图片与表情包 Vision；系统表情以文本标记传入。
- 语音、文件和视频目前不会传给模型。
- Agent 不具备网页浏览、命令执行或本机文件操作能力。

## 项目结构

```text
src/
  agents/configurable/ 通用配置驱动骨架
  agents/chiwu/        Chiwu 人设、关系、画像和记忆
  agents/elena/        Elena 人设（Chiwu 兼容实现 + Vision）
  plugins/human-chat/  真人化回复规划
  vision.ts            图片下载 / base64 转换
  agent.ts             Agent 适配器创建入口
  index.ts             OneBot WebSocket 与消息投递
configs/agents/        configurable 角色定义示例
start.bat / start.ps1  Windows 快捷启动
docs/
  ADDING_AGENT.md      新增 Agent 指南
  CONFIGURABLE_AGENT.md 配置驱动骨架说明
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
