# 私聊用户画像与独立消息缓冲

## 私聊用户画像

Chiwu 可以从私聊中保存少量、对后续聊天有帮助的稳定信息。画像不在群聊中读取或写入。

允许类别：

- `preference`：稳定偏好
- `habit`：重复出现的习惯
- `goal`：较稳定的目标
- `communication_style`：沟通方式偏好
- `stable_context`：对后续对话有帮助的稳定背景

每轮最多接受 2 条更新。用户明确说出的信息最高置信度为 0.95；轻度推测必须标记 `inferred=true`，置信度最高为 0.70。不确定时不应写入。

不会保存或推测医疗诊断、政治立场、宗教、性取向、财务、身份证、银行卡、精确地址等敏感信息。临时情绪、无关闲聊和消息原文也不应作为画像保存。

画像与聊天、关系状态一起保存在：

```text
data/chiwu/memory.json
```

记忆格式版本为 4。旧版 version 1、2、3 会自动读取，并在下次写入时升级。滚动摘要和事件记忆见 [`LONG_TERM_MEMORY.md`](LONG_TERM_MEMORY.md)。

私聊命令：

```text
/profile         查看当前画像
/forget-profile  只清除画像
/profile-edit list
/profile-edit add 偏好 喜欢科幻小说
/profile-edit set 1 习惯 睡前看书
/profile-edit remove 1
/profile-edit clear
/profile-edit QQ号 add 目标 准备研究生考试
/memory          查看滚动摘要和事件记忆
/forget-memory   只清除滚动摘要和事件记忆
/clear           清除整个当前会话，包括聊天、关系、画像、摘要和事件
```

`/profile-edit` 只允许指令白名单中的管理员使用。目标 QQ 号可以省略，省略时编辑发送者自己的私聊画像。支持的类别名称为：

- `偏好` 或 `preference`
- `习惯` 或 `habit`
- `目标` 或 `goal`
- `沟通` 或 `communication_style`
- `背景` 或 `stable_context`

手动添加或修改的内容标记为用户明确事实，置信度为 0.95。单条最长 80 字，敏感身份、医疗、政治、宗教、财务和精确地址等信息仍然拒绝保存。

## 独立消息缓冲

每个 `sessionId` 有独立缓冲：

```text
私聊：private:<QQ号>
群聊：group:<群号>:user:<QQ号>
```

默认设置：

```dotenv
CHIWU_BATCH_IDLE_MS=1800
CHIWU_BATCH_MAX_WAIT_MS=6000
CHIWU_BATCH_MAX_MESSAGES=8
CHIWU_BATCH_MAX_CHARACTERS=500
```

行为：

- 连续短消息之间不足 1.8 秒时继续聚合。
- 停顿 1.8 秒后把该会话当前消息合成一轮。
- 无论是否继续输入，第一条消息后最多等待 6 秒。
- 达到 8 条或 500 字时立即刷新。
- `/` 开头的命令不等待空闲窗口；已有消息会先按顺序处理。
- 同一会话中的批次按顺序执行。
- 不同会话有独立计时器和执行链，互不阻塞。

合并后的模型输入会保留边界，例如：

```text
用户连续发送了 3 条消息：
1. 我今天
2. 去学校
3. 遇到一件挺烦的事
```

这样可以减少重复 API 请求，也避免 agent 在用户尚未说完时抢着追问。
