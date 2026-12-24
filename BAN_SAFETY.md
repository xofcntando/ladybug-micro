# WhatsApp ban safety & Android compatibility (Ladybug Micro)

Ladybug Micro runs on top of unofficial WhatsApp Web libraries (Baileys, whatsapp-web.js).
WhatsApp does not officially permit bots on personal numbers, so every automated number
carries some ban risk. Micro reduces that risk and keeps replies renderable on Android.

## Android-safe outgoing format

- **Plain text by default.** The core watermark default is `''` (off); the default preset is
  `personal`; `markStyle` is forced to `text`. `applyWatermark` never adds a
  `contextInfo.externalAdReply` card to plain text — Android clients sometimes hide the text
  behind the card or drop the bubble. Legacy saved `AI 🫆 LADYBUG MINI` watermarks and
  `badge`/`card` styles are migrated to plain text on load.
- **Explicit watermark only.** A text tag is added only when the owner sets one
  (`.human mark <text>` or `.human mark on`). Interactive menus get the tag in `footer`.
- **Premium mark off by default.** `src/premiummark.js` defaults `pmEnabled: false`; its
  `externalAdReply` card is only produced when the premium mark is explicitly enabled, and is
  tagged internally so `safeSend` keeps it.
- **Internal flags stripped.** `__noSplit`, `__noCard` and any `_`-prefixed key are removed in
  `markSocket`, `humanizeSocket`, `premiummark.wrap`, `autopilot` and `safeSend`.
  `__noSplit` payloads bypass burst splitting and pacing and go out as one message.
- **Autopilot:** retries a failed send once (not twice), and never retries reactions, deletes,
  edits, polls or forwards.

## Outbound safety layer (`src/safeSend.js`)

Install it on a Baileys socket (optional, recommended for cloud bots):

```js
const { safeSend } = require('ladybug-micro');
safeSend.install(sock);
```

- Never sends to `@broadcast`, `status@broadcast` or `@newsletter`.
- Per-chat pacing: 1.2–2 s jittered minimum gap and 20 messages/minute cap, queued in order.
- Global cap: 60 messages/minute per bot.
- Duplicate suppression: an identical reply to the same chat within 60 s is dropped.
- Sanitises payloads: strips media-less `caption`, non-interactive `footer`, unapproved
  `contextInfo.externalAdReply`, `messageContextInfo`, `deviceSentMessage`.
- Logs a warning every 1000 outbound messages per day.
- Env overrides: `SAFE_SEND_MIN_GAP_MS`, `SAFE_SEND_MAX_GAP_MS`, `SAFE_SEND_CHAT_MAX_PER_MIN`,
  `SAFE_SEND_GLOBAL_MAX_PER_MIN`, `SAFE_SEND_DUP_WINDOW_MS`, `SAFE_SEND_DAILY_WARN_EVERY`.

## Incoming Android/LID parsing (`src/messageParse.js`)

- `unwrapMessage()` unwraps `ephemeralMessage`, `viewOnceMessage(V2)`, `documentWithCaptionMessage`,
  `deviceSentMessage`, `editedMessage` and nested containers.
- `extractBody()` reads conversation, extended text, image/video/document captions, button,
  list, template and interactive replies.
- `resolveSenderJid(sock, msg)` resolves `@lid` senders to phone-number JIDs using
  `participantAlt`, `remoteJidAlt`, `senderPn`, `sock.signalRepository.lidMapping.getPNForLID`
  and a small in-memory mapping cache. Replies should still go to the original `remoteJid`.
- `timestampMs()` normalises Baileys number/Long/string timestamps.

## Defaults that do not auto-send

`enabled` pacing never sends anything on its own. Presets default to `personal`; quiet hours,
after-hours notes and auto-replies only respond to inbound messages. The regulated preset
keeps its locked AI disclosure tag (`markStyle: 'text'`).

## Practical guidance

- Use a dedicated number, not your personal WhatsApp number.
- Keep broadcasts and mass mentions rare; pace them and cap batch sizes.
- Do not run two bot instances on the same session (`409 conflict`).
- Keep the WhatsApp library updated when the protocol changes.
- If a bot stops responding, check logs for `Error loading`, `[safe-send]`, connection close
  codes (`401` logged out, `515` restart required, `409/428/440` backoff) and LID diagnostics.
