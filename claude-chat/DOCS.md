# Claude Chat

Claude Chat is a Home Assistant app that serves a phone-friendly chat UI for Claude Code. It talks to the `claude` CLI directly, so a Claude Pro, Max, or Ultra subscription works without an Anthropic API key.

The UI is meant for the Home Assistant Companion app and mobile Safari: a full-height chat, large tap targets, streaming replies, session history, and inline tool approval.

## Installation

1. In Home Assistant, open **Settings → Apps**.
2. Open the menu and choose **Repositories**.
3. Add `https://github.com/chayelheinsen/ha-claude-chat`.
4. Install **Claude Chat**.
5. Start the app and choose **Open Web UI**. Turn on **Show in sidebar** if you want a **Claude Chat** panel.

The app supports `aarch64` and `amd64`. It needs Home Assistant Core 2026.12.0 or later.

## Sign in with a Claude subscription

You do **not** need an API key. This app never writes `ANTHROPIC_API_KEY`. Leave that variable unset unless you intentionally want API-key billing.

### Option A: in-app sign-in (recommended on a phone)

1. Open Claude Chat.
2. Tap the account button.
3. Tap **Start sign-in**.
4. Open the Anthropic login link. It opens in the browser.
5. Sign in with the claude.ai account that has your Pro, Max, or Ultra plan and approve access.
6. Copy the code Anthropic shows.
7. Return to Claude Chat, paste that code into the sign-in box, and tap **Submit code**.

Credentials are stored in `/data/home/.claude` and survive app restarts and updates.

### Option B: long-lived OAuth token

On a computer that already has Claude Code installed and signed in:

```bash
claude setup-token
```

Copy the token into the app option **Claude OAuth token**. That value is exported as `CLAUDE_CODE_OAUTH_TOKEN`. Leave the option empty if you signed in from the UI.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `oauth_token` | empty | Optional `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`. |
| `working_dir` | `/homeassistant` | Directory Claude Code uses as its workspace. |
| `default_model` | empty | Optional model alias or full name, such as `sonnet`. Empty uses the CLI default. |

Claude Code starts in **auto** mode (`--permission-mode auto`). There is no Ask / Edit / Plan selector in the chat header.

## Using the chat

- The session button opens the chat drawer. From there you can switch, rename, or delete a chat.
- **New chat** starts a fresh Claude Code session.
- Sessions resume with `claude --resume` after you leave a chat or restart the app.
- The composer stays available while Claude is working. **Send** queues a follow-up, and **Steer** interrupts the current turn and sends that message on the same session.
- Queued messages stay on the server, so they are still there if the phone app reconnects. Each queued chip has **Steer** and **×**.
- While Claude is working, **Stop** cancels the current turn and leaves queued messages paused. Send or Steer a message to continue.
- A short status line such as **Thinking…** or **Running Bash…** sits above the composer and does not cover the chat.
- On a desktop browser, **Pop out** keeps the chat in a small always-on-top window. Chrome, Edge, Brave, and Arc use Document Picture-in-Picture. Safari and Firefox open a compact popup instead. The button is hidden on phones and touch layouts.
- Inside the Home Assistant Ingress panel, **Pop out** first opens the same Ingress URL in a top-level tab, because Picture-in-Picture cannot start from an iframe. That tab shows **Open floating window**, which you tap once to create the floating window. **Bring back** returns the chat to the original page.
- Claude Code runs in auto mode. If it still asks to run a tool, tap **Allow** or **Deny**.
- Code blocks have a **Copy** button.
- On a new chat, the empty state offers **Check HA config**, **Check recent HA logs**, and **Review my automations**.

Home Assistant configuration is mounted at `/homeassistant`. Claude can also reach the Supervisor API with the app's Supervisor token, which is how prompts such as "Check recent HA logs" work.

## Persistence

| Path | Contents |
| --- | --- |
| `/data/home/.claude` | Claude Code credentials and session transcripts |
| `/data/sessions.json` | Chat titles, message history, queued follow-ups, and session metadata |

## Troubleshooting

**The UI loads but chat fails immediately.** Open the account button and confirm the status is signed in. If you set `oauth_token`, check that the token is complete and was generated with `claude setup-token`.

**The login link does nothing.** Long-press the link and open it in Safari, then return to Claude Chat to paste the code.

**Ingress shows a blank page.** Restart the app and open it from **Open Web UI** rather than a bookmarked Ingress URL from an older install.

**Claude cannot see config files.** Confirm `working_dir` is `/homeassistant` and that the app can map the Home Assistant config folder.

## Privileges

This app requests:

- Home Assistant Core API access, so Claude can inspect entities and call services
- Supervisor manager role, so Claude can read logs, app state, and create backups when asked
- Read/write access to the Home Assistant config, share, and media folders
- Read-only access to SSL certificates and backups

Those mounts are what let Claude work on your real Home Assistant setup from the chat.

## Support

Report issues at [https://github.com/chayelheinsen/ha-claude-chat/issues](https://github.com/chayelheinsen/ha-claude-chat/issues).
