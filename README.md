# pi-session-name

Pi extension that names every session automatically. The first message gives the
session an immediate name; the first turn starts a short model-written title in
parallel and replaces it. Names show in `/resume`, the footer and the terminal
title, and the OSC 7501 status message carries them to Rex tabs.

## Install

```bash
pi install git:github.com/zhaochunqi/pi-session-name
```

## Behaviour

- **Immediate name** on the first real prompt: the first sentence of the first
  line, spaces collapsed, control characters removed, trailing punctuation
  dropped, cut at a word boundary to 40 characters with `…`. Greetings such as
  `hi` / `你好` are skipped and the next prompt names the session.
- **Title in parallel**: the first turn starts one short request (max 200 output
  tokens, input capped at 1000 characters of user prompts plus the latest
  assistant answer) and replaces the derived name as soon as it returns — a long
  or interrupted turn still ends up named. Tokens are recorded in the session's
  usage. A failed request keeps the derived name and is not retried.
- **Your name wins.** A session started with `--name` or named with `/name` is
  never touched, and a rename made while the title request is in flight wins over
  the title. `/auto-name` asks for a fresh title from the current context on
  purpose.
- **Ephemeral sessions** (`--no-session`) are left unnamed.
- State lives in `session-name` custom entries: the last name the extension wrote
  and whether the title pass already ran, so resume and fork keep working, a
  resumed session with only a derived name gets its title on the next prompt, and
  no session spends a second title request.

## Configuration

Optional: `~/.pi/agent/session-name.json` (or `$PI_CODING_AGENT_DIR/session-name.json`).
All keys are optional; invalid values and unknown keys warn at session start and
keep the default.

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

| Key | Default | Meaning |
| --- | --- | --- |
| `mode` | `"auto"` | `"heuristic"` names from the prompt only and never calls a model |
| `model` | `null` | title model for both channels (`provider/id`); `null` = the session's model |
| `personalModel` | `null` | title model for personal sessions only |
| `companyModel` | `null` | title model for company sessions only |
| `maxLength` | `60` | longest title in characters |
| `notify` | `false` | show a notification when a title is set |

**Channel safety.** A session's channel comes from its model: ids containing
`company` (the company routing group) are company, everything else is personal.
Without a configured model the title request uses the session's own model, so it
never leaves the channel. A configured model is used only for its channel, and a
personal session refuses a model id containing `company` even when configured —
personal content never reaches the company route. An unavailable configured model
warns once and falls back to the session's model.

## Development

```bash
node --test session-name.test.ts
```
