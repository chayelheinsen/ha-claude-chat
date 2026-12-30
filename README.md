# Claude Chat for Home Assistant

Claude Chat is a Home Assistant app that puts Claude Code in a phone-friendly chat window. It is built for the Home Assistant Companion app and mobile Safari, and it uses a Claude Pro, Max, or Ultra subscription. An Anthropic API key is not required.

The app runs the official `claude` CLI in streaming JSON mode and serves the UI through Home Assistant Ingress. Supported architectures are `aarch64` and `amd64`.

[![Open your Home Assistant instance and show the add app repository dialog with this repository URL pre-filled.](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fchayelheinsen%2Fha-claude-chat)

## Features

- Mobile-first layout for iPhone: full-height chat, safe-area padding, large tap targets, and a composer that stays above the keyboard
- Streaming Markdown replies, with a Copy button on code blocks
- Compact tool rows and inline Allow / Deny prompts if Claude Code still asks to run a command or edit a file
- Session drawer to start, switch, rename, delete, and resume chats after an app restart
- Claude Code runs in `auto` permission mode, with background safety checks instead of Ask / Edit / Plan selectors
- Queue follow-up messages while Claude is working, or Steer to interrupt and redirect the current turn
- Stop button for an in-flight reply; queued messages stay paused until you send or steer
- Empty-state shortcuts for common Home Assistant questions, such as checking config, logs, and automations
- Light and dark themes that follow the system setting
- Desktop Pop out button for a small always-on-top window in Chrome, Edge, Brave, and Arc; Safari and Firefox open a compact popup

## Install

1. In Home Assistant, open **Settings → Apps**.
2. Open the menu and choose **Repositories**.
3. Add `https://github.com/chayelheinsen/ha-claude-chat`.
4. Install **Claude Chat**, start the app, and choose **Open Web UI**. Turn on **Show in sidebar** if you want a **Claude Chat** panel.
5. Sign in with your Claude subscription using one of the two paths below.

## Sign in with a Claude subscription

Do not set `ANTHROPIC_API_KEY` unless you intentionally want API-key billing. This app never writes that variable.

### In-app sign-in (best on a phone)

1. Open Claude Chat and tap the account button.
2. Tap **Start sign-in**.
3. Open the Anthropic login link, sign in with the claude.ai account that has your Pro, Max, or Ultra plan, and approve access.
4. Copy the code Anthropic shows.
5. Paste that code into Claude Chat and tap **Submit code**.

Credentials are stored in `/data/home/.claude` and survive app restarts and updates.

### Long-lived token from `claude setup-token`

On a computer that already has Claude Code installed and signed in:

```bash
claude setup-token
```

Copy the token into the app option **Claude OAuth token**. The app exports it as `CLAUDE_CODE_OAUTH_TOKEN`. Leave the option empty if you already signed in from the UI.

## Configuration

| Option | Default | Meaning |
| --- | --- | --- |
| `oauth_token` | empty | Optional `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`. |
| `working_dir` | `/homeassistant` | Directory Claude Code uses as its workspace. |
| `default_model` | empty | Optional model alias or full name, such as `sonnet`. Empty uses the CLI default. |

Claude Code starts with `--permission-mode auto`. If a tool still needs a decision, the chat shows an inline Allow / Deny card.

Home Assistant configuration is mounted at `/homeassistant`. The app also maps `/share`, `/media`, `/ssl` (read-only), and `/backup` (read-only). Claude can call the Supervisor and Home Assistant APIs with the app's Supervisor token.

Full setup, persistence, privileges, and troubleshooting notes are in [claude-chat/DOCS.md](claude-chat/DOCS.md).

## Development

Requires Node 22.

```bash
cd claude-chat
npm install
npm run typecheck
npm test
npm run build
```

`npm test` compiles the TypeScript server, then runs the suite with Node's built-in test runner (`node:test` and `node:assert/strict`). The tests use a mock `claude` CLI, so a real Claude login is not required.

Local server, after a build. If `claude` is on `PATH`, the server uses that binary:

```bash
cd claude-chat
npm run build
mkdir -p .data/home
HOME="$PWD/.data/home" \
  CLAUDE_CHAT_DATA_DIR="$PWD/.data" \
  DATA_DIR="$PWD/.data" \
  PORT=8099 \
  npm start
```

Then open [http://127.0.0.1:8099](http://127.0.0.1:8099).
