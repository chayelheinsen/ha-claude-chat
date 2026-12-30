# Changelog

## 1.0.5

- Add a desktop Pop out button that keeps Claude Chat in a small always-on-top window.
- Use Document Picture-in-Picture in Chrome, Edge, Brave, and Arc. Safari and Firefox get a compact popup.
- From the Home Assistant Ingress iframe, Pop out opens the chat top-level first, then a one-tap prompt starts the floating window.

## 1.0.4

- Keep the working status in the composer stack so it never covers the last lines of a reply.
- Show short labels such as Thinking…, Writing…, and Running Bash… instead of raw Claude Code stream names like `thinking_tokens`.

## 1.0.3

- Keep the composer available while Claude is working, and queue follow-up messages on the server.
- Steer mid-turn by interrupting the active Claude Code turn and sending the new message on the same session.
- Show queued messages above the composer, with Steer and remove actions, and keep Stop from auto-dispatching the queue.

## 1.0.2

- Render GitHub-style Markdown tables in chat replies, including on a phone.
- Keep streamed thinking and assistant text from duplicating, and separate later text blocks with a paragraph break.
- Tighten the mobile chat layout, tool rows, and header icons.
- Start Claude Code in `auto` permission mode and remove the Ask / Edit / Plan selector.

## 1.0.1

- Pin the Node 22 Debian base image in the Dockerfile so Home Assistant Supervisor cannot replace it with the Alpine default during install.

## 1.0.0

- Initial release: Ingress chat UI for Claude Code with subscription sign-in, streaming, sessions, and tool permission cards.
