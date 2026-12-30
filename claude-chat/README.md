# Claude Chat

Chat with Claude Code from your phone, inside Home Assistant.

This app runs the official `claude` CLI with your Claude Pro, Max, or Ultra subscription and serves a mobile-first chat UI through Ingress. It is meant for Home Assistant questions and edits when a terminal is awkward on a phone.

## Features

- Phone layout for the Companion app and mobile Safari
- Streaming replies, compact tool rows, and Allow / Deny prompts if Claude Code asks
- Claude Code auto permission mode
- Session history that resumes after a restart
- Queue follow-ups while Claude is working, or Steer to interrupt and send a new direction
- Desktop Pop out for a floating always-on-top chat window
- Subscription sign-in from the chat UI, or an optional `claude setup-token` value

## Install

1. In Home Assistant, open **Settings → Apps → Repositories**.
2. Add `https://github.com/chayelheinsen/ha-claude-chat`.
3. Install **Claude Chat** and start it.
4. Open the Web UI.
5. Sign in with your Claude subscription from the account button, or set **Claude OAuth token** in the app configuration.

Full setup notes are in [DOCS.md](DOCS.md).
