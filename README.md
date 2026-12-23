# Claude Chat for Home Assistant

Mobile-first chat UI for [Claude Code](https://code.claude.com/) served through Home Assistant Ingress. Built for iPhone (Home Assistant Companion app and mobile Safari), using a Claude Pro, Max, or Ultra subscription rather than an API key.

[![Open your Home Assistant instance and show the add app repository dialog with this repository URL pre-filled.](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fchayelheinsen%2Fha-claude-chat)

## Install

1. In Home Assistant, go to **Settings → Apps → Repositories**.
2. Add `https://github.com/chayelheinsen/ha-claude-chat`.
3. Install **Claude Chat**, start it, and open the Web UI (or enable **Show in sidebar**).
4. Sign in with your Claude subscription from the in-app **Sign in** button, or paste a `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token` into the app options.

See [claude-chat/DOCS.md](claude-chat/DOCS.md) for login steps, options, and troubleshooting.

## What you get

- Streaming chat with Claude Code against your Home Assistant config (`/homeassistant` by default)
- Session list with resume across app restarts
- Inline Allow / Deny cards when Claude asks to run a tool
- Subscription sign-in that works on a phone (tappable OAuth link + paste-the-code)
- Ingress UI that also runs locally on port `8099`

## Development

```bash
cd claude-chat
npm install
npm test
npm run typecheck
npm run build
```

Local server (uses a real `claude` binary on `PATH` if present):

```bash
cd claude-chat
HOME="$PWD/.data/home" DATA_DIR="$PWD/.data" PORT=8099 npm start
```
