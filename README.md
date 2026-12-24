# pi-session-name

Pi extension that names every session automatically. The first message gives the
session an immediate name (its first line, cut to 60 characters); after the first
turn a short model-written title replaces it. Names show in `/resume`, the footer
and the terminal title, and the OSC 7501 status message carries them to Rex tabs.

## Install

```bash
pi install git:github.com/zhaochunqi/pi-session-name
```

## Behaviour

- **Immediate name** on the first real prompt: the first non-empty line, spaces
  collapsed, control characters removed, cut to 60 characters with `…`. Greetings
  such as `hi` / `你好` are skipped and the next prompt names the session.
- **Title after the first turn** (`agent_settled`): one request to the session's
  own model (`ctx.model`) — the same channel the conversation is already on, so a
  personal session never reaches the company provider. Tokens are recorded in the
  session's usage. The request runs once per session; a failure keeps the derived
  name.
- **Your name wins.** A session started with `--name` or named with `/name` is
  never touched, and a rename made while the title request is in flight wins over
  the title. `/auto-name` asks for a fresh title from the current context on
  purpose.
- **Ephemeral sessions** (`--no-session`) are left unnamed.
- State lives in `session-name` custom entries: the last name the extension wrote
  and whether the title pass already ran, so resume and fork keep working and do
  not spend a second title request.

## Token cost

One short request per session (max 64 output tokens, input capped at 1000
characters of user prompts), made to the session's own model and logged to the
session's usage.

## Development

```bash
node --test session-name.test.ts
```
