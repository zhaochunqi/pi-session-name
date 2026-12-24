# pi-session-name

自动给每个 Pi 会话起名字的扩展。第一条消息先给一个立刻可见的名字（首行，截到 60 字），
第一轮结束后再用模型写成短标题替换。名字会出现在 `/resume`、footer、终端标题，
OSC 7501 状态消息也会带上，Rex 的 tab 直接能看到。

## 安装

```bash
pi install git:github.com/zhaochunqi/pi-session-name
```

## 行为

- **立刻命名**：第一条真正的 prompt 到来时，取第一行，折叠空白、去掉控制字符，
  超过 60 字截断加 `…`。`hi` / `你好` 这类问候跳过，等下一句任务再命名。
- **第一轮后用标题替换**（`agent_settled`）：向会话自己的模型发一次请求
  （`ctx.model`）—— 和对话在同一条通道上，personal 会话不会打到 company。
  消耗记进会话用量。每个会话只发一次；失败就保留派生名。
- **你自己的名字优先**：`--name` 或 `/name` 命名过的会话不会被改；标题请求在途时
  你改了名字，以你的为准。想主动重生成标题用 `/auto-name`。
- **临时会话**（`--no-session`）不命名。
- 状态存在 `session-name` custom entry 里：扩展上次写入的名字和标题是否已经跑过。
  resume / fork 后依然知道自己写的是哪个名字，也不会重复花钱。

## 代价

每个会话一次短请求（输出最多 64 token，输入最多 1000 字符的用户消息），
用的是会话当前模型，用量记进会话。

## 开发

```bash
node --test session-name.test.ts
```
