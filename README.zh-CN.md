# pi-session-name

自动给每个 Pi 会话起名字的扩展。第一条消息立刻给一个名字；第一轮同时用模型生成短标题并替换它。
名字出现在 `/resume`、footer、终端标题，OSC 7501 状态消息也会带上，Rex 的 tab 直接能看到。

## 安装

```bash
pi install git:github.com/zhaochunqi/pi-session-name
```

## 行为

- **立刻命名**：第一条真正的 prompt 到来时，取第一行第一句，折叠空白、去掉控制字符、去掉尾部标点，
  超过 40 字在词边界截断加 `…`。`hi` / `你好` 这类问候跳过，等下一句任务再命名。
- **标题并行生成**：第一轮就并行发一次短请求（输出最多 200 token，输入最多 1000 字符的用户消息
  加最近的 assistant 回答），返回后替换派生名 —— 回合再长或中途被关，会话也已经有标题。
  消耗记进会话用量；失败保留派生名，不重试。
- **你自己的名字优先**：`--name` 或 `/name` 命名过的会话不会被改；标题请求在途时你改了名，以你的为准。
  想主动重生成标题用 `/auto-name`。
- **临时会话**（`--no-session`）不命名。
- 状态存在 `session-name` custom entry 里：扩展上次写入的名字和标题是否已经跑过。resume / fork 后
  依然知道自己写的是哪个名字；只有派生名的旧会话在下次 prompt 时补上标题；不会重复花钱。

## 配置

可选：`~/.pi/agent/session-name.json`（或 `$PI_CODING_AGENT_DIR/session-name.json`）。
所有键都可省略；非法值和未知键在 session 启动时告警并保持默认值。

```json
{
  "mode": "auto",
  "model": null,
  "personalModel": "magpie/api-local/local-deepseek-flash",
  "companyModel": null,
  "maxLength": 60,
  "notify": false
}
```

| 键 | 默认 | 含义 |
| --- | --- | --- |
| `mode` | `"auto"` | `"heuristic"` 只用 prompt 派生名，完全不调用模型 |
| `model` | `null` | 两个通道通用的标题模型（`provider/id`）；`null` = 用会话当前模型 |
| `personalModel` | `null` | 仅 personal 会话使用的标题模型 |
| `companyModel` | `null` | 仅 company 会话使用的标题模型 |
| `maxLength` | `60` | 标题最大字数 |
| `notify` | `false` | 设置标题时弹通知 |

**通道安全**：会话通道由模型判断（id 含 `company` 的是 company 路由组），其余是 personal。
不配置模型时用会话自己的模型，不会跨通道。配置了模型也只在对应通道生效；personal 会话
即使配置了含 `company` 的模型也会拒绝 —— personal 内容永远不进 company 路由。配置的模型
不可用时告警一次并退回会话模型。

## 开发

```bash
node --test session-name.test.ts
```
