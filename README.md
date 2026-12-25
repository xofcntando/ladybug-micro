<p align="center"><img src="public/ntandomods-mark.png" width="110" alt="Ntandomods"><br><strong>Ladybug Micro by Ntandomods</strong><br><em>Systems, made with love</em></p>

# Ladybug Micro (Beta)

> **Beta.** Personal and business presets are ready to try. The regulated (bank) preset provides building blocks, not a compliance certificate: have your legal and security team review it, and use the official WhatsApp Business Platform for customer service at a bank. Use `MICRO_AUTOUPDATE=0` to pin a bot if you need change control during the beta.

A tiny, zero-dependency layer that makes a WhatsApp bot feel human **without making it slower**.

- Read receipt after a short jittered pause
- "typing..." shown **while the command runs** (no auditory/recording presence)
- Typing time is topped up only by the remainder: slow commands get **zero** extra delay
- Per-chat ordering with a small gap between bursts
- **Duplicate guard:** the same message delivered twice runs once
- **Flood limit:** max 6 commands per sender per 10 s (owner exempt), one polite warning, then silence
- **Quiet hours:** `.human quiet 23:00 06:00` uses slower, natural pacing at night (never refuses)
- **Stats:** `.human stats` in chat, or `GET /stats` (Bearer token) on the service
- Two speeds: `fast` (cap ~1.2 s, default) and `natural` (cap ~6 s)
- Never sends on its own; presence failures never block a reply

## Use in a Baileys bot
```js
const micro = require('./src/humanize');
sock = micro.humanizeSocket(sock);          // wrap once
micro.onIncoming(sock, msg);                // call when a command starts
micro.save({ mode: 'natural' });            // optional
```
Kill switch: `LADYBUG_HUMANIZE=0`. Data dir: `MICRO_DATA_DIR` (local fallback; the deployed service uses Supabase when configured).

## Deploy on Render
1. Push this repo to GitHub.
2. Render → New → Blueprint → pick the repo (uses `render.yaml`, free plan).
3. Set `SUPABASE_SECRET_KEY` in the Render service environment (the Supabase service role key, `sync: false` in `render.yaml`; never commit it).
4. Apply the SQL migration in `supabase/migrations/` to your Supabase project.
5. Done. `GET /healthz` is the health check.

## Storage (Supabase Postgres)
The deployed service stores its state in Supabase Postgres through PostgREST (plain `fetch`, no npm dependency) whenever `SUPABASE_URL` and `SUPABASE_SECRET_KEY` are set. Tables live in the `public` schema with a `micro_` prefix, RLS is enabled, and no public policies are created (the service role key bypasses RLS):

| Table | Contents |
|---|---|
| `micro_settings` | Humanize/Micro OS settings, preset, watermark, pause state and per-chat overrides (single `default` row, JSONB) |
| `micro_stats` | Handled, duplicate, limited, typed, read and burst counters (single `default` row, JSONB) |
| `micro_guards` | Dedupe/flood/rate-limit guard state (single `default` row, JSONB) |
| `micro_logs` | Metadata-only audit events (one row per event; never message text or phone numbers) |
| `micro_documents` | JSON documents for automations, webhooks, search docs and MCP config (one row per collection) |

Apply `supabase/migrations/0001_micro_store.sql` once in the Supabase SQL editor or with the Supabase CLI. The service hydrates the cache at startup and writes through to PostgREST.

Environment variables:
- `SUPABASE_URL` — Supabase project URL (set in `render.yaml`).
- `SUPABASE_SECRET_KEY` — Supabase service role key (set in Render, `sync: false`; required for Supabase storage).
- `MICRO_DATA_DIR` — data directory for the local file fallback used by tests and standalone bots. When the Supabase variables are absent, settings/audit/automations/webhooks/search docs/MCP config fall back to files under `MICRO_DATA_DIR` / `data/` as before.

The bot-side core (installed by `install-into-ladybug-mini.js`) keeps its privacy contract: it makes no network calls and stores its own settings file locally under `MICRO_DATA_DIR`; the Supabase bridge is stripped from the signed bot core and used only by the service.

### Pacing API (for any bot or site)
```
POST /plan   Authorization: Bearer $MICRO_TOKEN
{"text":"your reply","mode":"fast","elapsedMs":400}
-> {"readDelayMs":312,"typingMs":611,"waitMs":211,"presence":"composing"}
```
`MICRO_TOKEN` is optional: leave it unset and the API and Micro OS work without a token. Set your own value on Render to require `Authorization: Bearer <token>`.

## Ntando Till POS integration

Ladybug Micro can read sales data from a Ntando Till instance and receive till alerts.
It is zero-dependency (plain `fetch`). Link a till per chat (owner only) with
`.till link <url> <api-key>`, or set `TIL_URL` and `TIL_API_KEY` on the service.

The till expects the machine API key in the **`X-API-Key`** header (create one as an
admin with `POST /api/admin/api-keys` on the till; a key bound to a premises only sees
that store, an unbound key sees the group).

### Bot commands

| Command | What it returns |
| --- | --- |
| `.till` | Today's sales summary: gross, orders, average ticket, payment mix, top 3 sellers |
| `.till stock` | Low stock / reorder list |
| `.till sales [date]` | Sales summary for a date (`YYYY-MM-DD`) |
| `.till turnover [day\|week\|month]` | Turnover vs previous period |
| `.till pnl [day\|week\|month]` | Profit & loss (turnover, cost of sales, expenses, net profit) |
| `.till shift` | Open shifts / cash-up status |
| `.till receipt <order-ref>` | Public receipt link for an order |
| `.till link <url> <api-key>` | Owner only — save the till connection for this chat |
| `.till unlink` | Owner only — remove the saved connection |

Commands are implemented in `src/command.js` (exported as `command.till`, also reachable
through `.human`'s dispatcher) and can be called over the service API with
`POST /api/command {"command":"till","args":["stock"]}`.

### Service endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/api/till/status` | public | `{ configured, url, lastCheck, ok }` (never returns the API key) |
| POST | `/api/till/link` | MICRO_TOKEN | `{ url, apiKey, chat? }` — save a connection |
| POST | `/api/till/unlink` | MICRO_TOKEN | remove the connection |
| POST | `/api/till/alert` | `X-Till-Secret: <TIL_ALERT_SECRET>` or `Authorization: Bearer <MICRO_TOKEN>` | accept `{ type, text, chatJid }` |
| GET | `/api/till/alerts?after=` | MICRO_TOKEN | list queued alerts |

Alert `type` is one of `daily-summary`, `low-stock`, `large-sale`, `shift-closed`.
Micro has no direct WhatsApp sender, so an accepted alert is **queued** as a notification
document and emitted as the **`till.alert`** webhook event (`webhooks.js`). A bot can pick
it up from the webhook payload or by polling `GET /api/till/alerts?after=<lastId>` and send
the text to `chatJid` with its own WhatsApp socket.

Environment variables: `TIL_URL`, `TIL_API_KEY`, `TIL_ALERT_SECRET` (shared secret the till
sends in `X-Till-Secret`; `MICRO_TOKEN` is also accepted on `/api/till/alert`).

The Micro OS desktop and the landing page include a **Ntando Till** card showing the live
connection status and the commands the bot can run.

## Automatic upgrades (v1.2): upgrade Micro, not every bot
Run the installer **once** per bot. After that, Micro upgrades reach the bot by themselves.

What the installer puts in the bot: a small fixed **loader** (`utils/humanize.js`) plus the **core** that was current at install time (`utils/humanize-core.js`). The `.human` command is a thin doorway into the core, so new commands arrive with core upgrades too. `handler.js` is never touched again.

How an upgrade ships:
1. You change the code here and run `node scripts/release.js` (needs the release signing key in `MICRO_SIGNING_KEY`). It builds the core, signs it with the Ed25519 release key and writes `public/updates/manifest.json` and `core.js`. `npm test` fails if you forget.
2. Merge and let Render deploy. Every bot checks `GET /updates/manifest.json` on your Micro service 15-30 s after start and every 6 hours, downloads the new core if its version is higher, and **starts it on the next restart**. `.human update` checks right now.

Why it is safe to let bots update themselves:
- Bots only accept code **signed by your release key**; the public key is baked into the loader. Someone who gets into GitHub, Render or the domain still cannot push code to bots without the private key.
- File hash must match the signed hash, versions only go forward, downloads are capped at 600 KB, redirects are refused, and only your Micro service is contacted (never GitHub).
- A downloaded core that fails to load, or does not survive 3 starts in a row, is skipped and the installed core keeps running. Settings live in `database/` and are never touched by an update.
- Banks and anyone needing change control: set `MICRO_AUTOUPDATE=0` on that bot to pin it to the installed core. The core only ever changes when you run the installer.
- `MICRO_URL=https://...` overrides the update source per bot; `--url` sets it at install time.

Bots installed with v1.0 or v1.1 have no loader yet, so they need the installer run one more time. `--check` shows which layout a bot has.

Keep the signing key safe. If it leaks, publish a new keypair (`keys/update.pub`) and re-run the installer on bots, since the public key is baked in.

## Service presets (v1.1): personal bots, small businesses, banks
`.human preset advanced|personal|business|regulated` (owner only)

### v2.5 — the premium menu can replace `.menu`

`.micro menu on` makes the Micro menu answer to your bot's own `.menu` (and its aliases); `.micro menu off`
brings the original back instantly. `.micro menu names menu,help` chooses which commands it answers to,
`.micro menu` shows the state. Off by default. If the premium menu ever throws, the original menu runs
instead, so users are never left without one. Hints inside the menu say `.menu fun` while it is active.
It works through one hook the installer adds to `handler.js` (`microMenu.pick(commandName, command)`);
older installs get it when you re-run the installer, and `--uninstall` removes it cleanly.

### v2.4 — premium menu from Micro

`.micromenu` (aliases `.mmenu`, `.pmenu`) builds a menu from the bot's real `commands/` folder, styled by
the watermark theme and fitted by the fit engine: `.micromenu` (categories), `.micromenu fun` (a section,
prefixes work), `.micromenu search ping`, `.micromenu all` (a few messages). Owner-only sections are hidden
from other users, user names cannot inject formatting, and every line is measured so nothing wraps.
Installed by the installer (`utils/micromenu.js` + `commands/general/micromenu.js`). A live demo built from
the bundled index is on the site and at `GET /api/menu?q=&theme=`.

### v2.3 — the fit release: watermarks that fit, plus smart tagging

**Why.** Long `═════` rulers, boxes and wide fonts wrap on a phone, so a tidy menu turns into a
staircase and the link-card subtitle is cut mid-word ("Concierge · 02:..."). v2.3 measures every
tag and keeps it inside the screen.

- **Fit engine** (`pmFit`, on by default). Each tag has a width budget (`pmMaxWidth`, 34 columns; the
  card subtitle gets 30). When the tag is too wide, optional parts drop in a fixed order (date, verified
  tick, clock) and only then is the name shortened with an ellipsis. Emoji count as 2 columns, math
  fonts as ~1.25, capitals wider than lower case, so the estimate matches what phones draw.
- **No more repeated text.** The card subtitle no longer repeats the clock the title already shows,
  and never prints "Verified" twice.
- **Menus fit too.** Any run of `═ ─ ━ ▬` longer than `pmRule` (18) is clamped in every text, caption
  and footer the bot sends, even when the watermark is off. Code fences, URLs and normal prose are
  never touched, and the pass is idempotent. Frames (`box`, `double`, `heavy`) have no side walls any
  more, because a proportional font can never line a right-hand wall up.
- **Ntandomods card thumbnail.** The link card now shows the Ntandomods mark (3.9 KB). `pmThumb`:
  `ntandomods` (default) | `ladybug` | `none`.
- **Smart tagging.** `pmEvery` tags a chat at most once per N minutes, `pmMinChars` skips one-word
  replies, `pmChats` limits tags to `private` or `groups`, `pmTaglines` rotates up to 8 taglines so
  replies are not byte-identical.
- **Two new themes:** `ntandomods` (brand orange, "Systems, made with love") and `compact` (26 columns).
- **Fit Lab** on the site and `POST /api/fit {"text","rule"}` (public, stateless) show what a phone will do
  with a menu before and after fitting.
- **Fixed:** the three logo files were committed as base64 text, so the site showed broken images.
  They are real PNGs again (mark, lockup, favicon) and `npm test` now fails if that happens again.

Commands: `.micro mark lint` (measures everything and lists warnings), `.micro mark fit on|off|<16-60>`,
`.micro mark rule <4-40>`, `.micro mark thumb ntandomods|ladybug|none`, `.micro mark every <minutes>`,
`.micro mark minchars <n>`, `.micro mark chats all|private|groups`, `.micro mark taglines add <text>|clear`,
`.micro mark theme ntandomods|compact`.

The signed core is unchanged (still v1.6.1), so no release step is needed. The premium watermark lives
in `utils/premiummark.js`, which the installer copies: **re-run the installer once per bot** to pick up
v2.3 (settings in `database/` are kept).

### v1.4 — advanced features and the upgraded watermark

**Watermark v2.** The tag is now rendered by `renderMark(cfg)` and can be framed, stamped
with the local time, and carry an invisible per-install fingerprint:

| Setting | Values | What it does |
|---|---|---|
| `markFont` | `smallcaps` `bold` `mono` `italic` `serif` `double` `circled` `fullwidth` `plain` | Unicode look-alike fonts |
| `markFrame` | `none` `box` `pill` `line` `brackets` | draws a frame around the tag (text styles) |
| `markTime` | on / off | appends `· HH:MM` (badge: goes in the card body) |
| `markInvisible` | on / off | appends a zero-width fingerprint derived from the install salt, so a leaked screenshot can be traced back |
| `markSub` | text | the badge card's subtitle line |

```
╭──────────────────────╮
│ AI 🫆 LADYBUG MINI · 16:42 │
╰──────────────────────╯
```
`.human mark preview` shows exactly what a reply will look like. Idempotency is
preserved: the tag is compared on its bare styled core, so frames, clocks and
zero-width characters never cause a second tag.

**Advanced features.**

- **Burst splitting** (`split`, `splitMin`, `splitMax`) — long text replies are cut on
  sentence boundaries into 2-3 human-sized bubbles, each with its own typing time.
  The tag rides on the first bubble (or the last, when `markPos` is `bottom`); media,
  menus and edits are never split.
- **Thinking pause** (`think`) — on a wait longer than 1.5 s the indicator goes
  composing → paused → composing, like someone who stops to think mid-sentence.
- **VIP fast lane** (`vip`) — listed numbers always get the fast profile and skip
  quiet-hours slowdown. `.human vip add|del|list <number>`.
- **Per-chat rate limit** (`chatLimit`) — at most N outbound messages a minute to one
  chat; extra messages wait for the window instead of being dropped.
- **Warm-up ramp** (`warmup`) — a fresh install starts at 3 commands / 10 s for the
  first 24 h, 5 for the next 48 h, then the configured limit.

Commands: `.human split on|off|<min chars>`, `.human think on|off`,
`.human chatlimit N`, `.human warmup on|off`, `.human vip add|del|list <number>`,
`.human mark frame none|box|pill|line|brackets`, `.human mark time on|off`,
`.human mark hidden on|off`, `.human mark sub <text>`, `.human mark preview`.

### v1.3 — `advanced` preset (default) and no auditory presence
`advanced` is the default preset. It turns on the full feature set: natural pacing,
flood limit 10, duplicate guard, read receipts, typing, audit trail, quiet hours
(23:00-06:00) and the badge/smallcaps watermark.

Auditory presence is **removed**: voice notes and audio files never trigger a
"recording..." indicator. `presenceFor()` returns `null` for any audio payload and
the whatsapp-web.js adapter no longer calls `sendStateRecording()`.

| | advanced | personal | business | regulated (bank, lender, insurer) |
|---|---|---|---|---|
| Pacing | natural | fast | natural | natural |
| Flood limit | 10 | 6 | 8 | 5 (locked to 1-10) |
| Duplicate guard | on | on | on, locked | on, locked |
| Audit trail | on | off | on | on, locked |
| AI disclosure tag | owner's choice | owner's choice | owner's choice | plain-text tag, cannot be removed |
| Pacing can be turned off | yes | yes | yes | no |

Locks are enforced when saving **and** when loading, so editing `database/humanize.json` by hand cannot weaken the regulated preset. Only the `LADYBUG_HUMANIZE=0` kill switch (remove the layer entirely) and `--uninstall` bypass it.

- **Business hours:** `.human hours 09:00 17:00 weekdays` (also `daily`, `weekends`, `mon,wed,fri`; `hours off`). Outside hours pacing goes natural.
- **After-hours note:** `.human afterhours We reply from 09:00.` Sent once per customer per 6 hours, only as a reply to someone who just messaged, never to the owner. `afterhours off` removes it.
- **Audit trail:** `.human audit` shows the last events; `audit on|off` where allowed. The file `database/humanize-audit.jsonl` records time, event type and a keyed-hash customer id. It never contains message text or phone numbers, and rotates at 512 KB.
- Settings are validated and written atomically.

Installer extras: `--check` (installed version), `--dry-run` (verify the patch applies, change nothing). Re-running the installer upgrades the layer and keeps your settings.

Compliance note: the presets are tools, not legal advice. A bank still needs the official WhatsApp Business Platform, its own data-protection review and retention policy.

## Watermark
Every outgoing text and caption gets a tag, default **AI🫆** as a header. Never added twice, never on reactions, buttons or polls.
`.human mark <text>` · `.human mark top|bottom` · `.human mark off|on`. Max 60 characters.

**Style:** `badge` (default) is a single small card on the bubble: bold **AI🫆**, a grey "Ladybug Mini · Ntandomods" line and the ladybug thumbnail. WhatsApp does not let people select or copy card text. `.human mark style text` switches to a plain copyable line. WhatsApp gives bots no way to put text inside the timestamp row, so the badge is the closest thing to "beside the time". Tap target: `.human mark link <https url>` or `.human mark link off`; GitHub links are always refused and stripped.

**Covers every command and every send path.** Text, captions, images, video, documents, stickers, voice notes, and the footer of button and list menus. The installer patches the socket itself, so welcome messages, antilink warnings, auto-replies and weekly songs are tagged too, not only command replies. Reactions, deletes, edits, polls and forwards are never touched. Status and newsletter sends are skipped.

## Privacy
The layer that runs inside your bot makes **no network calls**, reads **no files except its own settings file**, never scans directories, never reads your environment (only `LADYBUG_HUMANIZE` and `MICRO_DATA_DIR`) and never links to GitHub. Any GitHub link found on a card is stripped before sending. `npm test` enforces this (`test/privacy.test.js`).

## Works with
- **Baileys** and forks (default)
- **whatsapp-web.js** (`wrap(client)` auto-detects it)
- **Any other client** via `wrap({}, 'generic', { sendText, setTyping, markRead })`
- **Website chat widgets**: `<script src="https://YOUR-SERVICE.onrender.com/micro-widget.js"></script>` then `LadybugMicro.reply(box, text, {mode:'fast'})`
- Text, captions, images, video, documents, stickers, voice notes (no presence), CJK/Arabic/Hebrew typing speed

```js
const { wrap } = require('./src/adapters');
client = wrap(client);              // then client.micro.onIncoming(msg) when a command starts
```

## Commands (owner)
`.human on|off|fast|natural|read on/off|typing on/off|dedupe on/off|limit N|quiet HH:MM HH:MM|quiet off|preset ...|hours ...|afterhours ...|audit|stats`

## Test
`npm test`

## Add it to Ladybug Mini (one command)
```
node install-into-ladybug-mini.js /path/to/Ladybug-Mini   # folder that contains handler.js
```
It copies the layer, adds the owner command `.human on|off|fast|natural|read on/off|typing on/off`,
and patches `handler.js` (backup: `handler.js.micro.bak`). Safe to run twice; stops without changes
if `handler.js` differs from what it expects. Remove with `--uninstall`.
Restart the bot afterwards. In the full Ladybug Cloud Platform this is already built in.

### v1.5 — account-safety guard (`src/guard.js`)
- **Spintax:** `guard.spin('{Hi|Hello|Hey} there')` varies broadcast text; a seed makes retries identical. Braces without `|` are untouched.
- **Circuit breaker:** `new guard.Guard({failLimit, cooldownMs})` — `.before(chat)` returns ms to wait, `.ok()` / `.fail()` feed it send results. A burst of failures delays sends, it never drops them.
- **Daily cap and per-chat minimum gap:** `dailyCap`, `minGapMs`; `before()` throws `DAILY_CAP` once the cap is hit, and resets at UTC midnight.
- **Circadian pacing:** `guard.circadian()` returns a 0.6-1.3 multiplier for typing delays by time of day.
Exposed as `require('ladybug-micro').guard`; wire it in front of your send function.

### v1.6 - the Chip: one call, any bot
```js
const { chip } = require('ladybug-micro');
sock = chip(sock);                                 // Baileys, whatsapp-web.js, or any object with sendMessage(jid, text)
sock = chip(sock, { profile: 'student' });         // personal number: light, small daily cap
sock = chip(sock, { profile: 'business' });        // natural pacing, audit trail, duplicate guard locked
sock = chip(sock, { profile: 'bank' });            // regulated preset: locks on, AI disclosure fixed, no text variation
sock = chip(sock, { profile: 'unlimited' });       // no flood limit, no per-chat limit, no daily cap, no warm-up
sock.chip.onIncoming(msg);                         // call when a command starts
sock.chip.doctor();                                // { ok, warnings[], info } health check
sock.chip.switch('business');                      // change profile at runtime
```
- Profiles bundle the preset **and** the guard (circuit breaker, daily cap, per-chat gap, spintax), so nothing else needs configuring.
- Works outside Ladybug: a client that only has `sendMessage` is wrapped automatically; for anything else pass `{ adapter: 'generic', generic: { sendText, setTyping, markRead } }`.
- `unlimited` lifts every throttle this layer owns. WhatsApp's own server-side limits still apply, and the duplicate guard, circuit breaker and AI tag stay on. It is refused on `bank`, whose limits are locked.
- Build fix: the signed core now bundles `guard.js` (it was missing, so a downloaded core could not load). Run `node scripts/release.js` with `MICRO_SIGNING_KEY` to publish v1.6.0.

**Key rotation (v1.6.1).** The release key was replaced with a new Ed25519 pair (`keys/update.pub`). Bots installed before v1.6.1 trust an older public key, so they cannot verify v1.6.1: re-run the installer once on each of them (`node install-into-ladybug-mini.js <bot folder>`). After that, `.human update` works as described above. The private key is stored as `MICRO_SIGNING_KEY` in the hosting environment (Render), never in the repo.

## Micro OS (control center)

Open **`/os`** on the running service for a browser desktop that shows and controls Micro:

* **My Bot** — live enabled/mode/preset status, watermark preview, one-click fast/natural/toggle.
* **Control Panel** — edit every setting (pacing, quiet hours, business hours, split, think, VIP, watermark) with preset locks enforced; changes write the same settings file the bot uses.
* **Stats Monitor** — handled, duplicates, flood-limited, reads, typing time, latency saved, bursts.
* **Pacing Lab** — simulate any reply (mode, elapsed work time, burst split) against the live pacing rules.
* **Watermark Studio** — live WhatsApp-style preview of the tag, badge/text styles, frame, clock and invisible fingerprint.
* **WhatsApp Demo** — type a message and watch the read delay, typing indicator and watermarked reply play out.
* **Audit Log** — recent metadata-only events.
* **Commands** — full `.human` command reference and API notes.

Control APIs (Bearer `MICRO_TOKEN` only when you set it): `GET /api/status`, `GET/POST /api/settings`,
`POST /api/preset`, `POST /api/simulate`, `POST /api/mark-preview`, `GET /api/audit`.

## Micro Plus (v1.8) — pause, per-chat modes, health, backup

Sits outside the signed core so it ships without a release signature:

```js
const { plus } = require('ladybug-micro');
sock = plus.wrap(humanize.humanizeSocket(sock), sock);   // after the pacing wrapper
plus.onIncoming(sock, msg, info);                        // instead of humanize.onIncoming
```

Bot commands (owner):

```
.micro pause [minutes]                  snooze pacing (default 60, max 1440) — auto-resumes
.micro resume                           resume immediately
.micro chat <number> fast|natural|off|reset
.micro chat list
.micro doctor                           health check with warnings
.micro status                           pause + overrides summary
```

* **Pause** sends replies immediately while paused (the watermark still applies) and resumes by itself.
* **Per-chat modes** override pacing for one number/jid: `fast`, `natural`, or `off` (no pacing, no read receipts).
* **Doctor** reports pause state, kill switch, dedupe, audit, typing, preset and autopilot health.
* **Backup** (`GET /api/export`, `POST /api/import`) saves/restores settings without the install salt.
* **Micro OS** adds a **Health** app (warnings, per-chat overrides, download/import settings JSON) and Pause/Resume buttons on My Bot.
* **Server API** additions: `GET /api/doctor`, `POST /api/pause`, `POST /api/chat-mode`, `GET /api/export`, `POST /api/import`.


## Micro Search (v2.0) — search engine for everything Micro knows

Open the **Search** app in Micro OS (or press **Ctrl+K** anywhere) for a real search engine:

* **Local index** (BM25 + prefix + typo tolerance): all 180+ Ladybug bot commands from
  `public/commands.json`, Micro and `.micro` commands, every setting, preset, feature,
  API endpoint, live audit events and your own notes/FAQ docs.
* **Web tab**: live results from Bing RSS with DuckDuckGo HTML fallback (title, URL, snippet, host), no API key.
* **Tabs**: All, Commands, Settings, Features, API, Audit, Docs, Web; results open the
  matching app, copy a command, or open a link.
* **Custom docs**: add notes/FAQ to the index from the Docs tab or `POST /api/search/docs`.

APIs:

```
GET    /api/search?q=&type=all|command|setting|preset|feature|api|audit|doc&limit=25&web=1
GET    /api/search/suggest?q=
GET    /api/search/stats
GET    /api/websearch?q=&limit=8
POST   /api/search/docs        {"title":"...","text":"...","url":"...","tags":["faq"]}   (token)
DELETE /api/search/docs?id=...                                                          (token)
```

`commands.json` is generated from the bot source: `node scripts/index-commands.js /path/to/bots/ladybug`.


## Premium watermark (v2.0)

A richer watermark layer (`src/premiummark.js`) that replaces the classic tag when enabled:

* **Themes:** `classic`, `premium`, `luxury`, `neon`, `minimal`, `verified`, `bank`
* **16 Unicode fonts:** smallcaps, bold, mono, italic, serif, script, fraktur, bubble, square, tiny, inverted, wide, circled, fullwidth, leet, plain
* **15 frames:** box, double, heavy, rounded, star, sparkle, brackets, corners, tech, dotted, wave, fire, pill, line, none
* **Extras:** emoji badge, tagline, signature footer, divider (line/dots/stars/double/wave), clock stamp, date stamp, verified mark, bold/uppercase, custom tap link
* **Badge styles:** premium WhatsApp card (`externalAdReply` with title, tagline, thumbnail) or copyable text block
* Replaces the classic watermark cleanly (no double tag) and stays idempotent on retries/bursts

Bot command (owner):

```
.micro mark theme premium|luxury|neon|verified|minimal|classic|bank
.micro mark on|off
.micro mark preview
```

Micro OS → **Watermark Studio** has a Premium section with theme presets, every field and a live preview.
Server API: `POST /api/mark-theme {"theme":"luxury"}`, and `POST /api/mark-preview` now returns `premium` + theme/font/frame lists.


## Micro v2.2 — MCP servers

Connect Model Context Protocol servers (stdio) from the same JSON shape as Claude Desktop / mcp-remote:

```json
{
  "mcpServers": {
    "RapidAPI Hub - API Web Access Management": {
      "command": "npx",
      "args": ["mcp-remote", "https://mcp.rapidapi.com",
        "--header", "x-api-host: api-web-access-management.p.rapidapi.com",
        "--header", "x-api-key: YOUR_RAPIDAPI_KEY"]
    }
  }
}
```

Where the config comes from (first wins):

1. `MICRO_MCP_CONFIG` env var — inline JSON or a path to a JSON file
2. `data/mcp.json` (gitignored, written by `POST /api/mcp/config`)
3. `RAPIDAPI_API_KEY` env var — builds the RapidAPI Hub web access server automatically (key never committed)

APIs: `GET /api/mcp`, `POST /api/mcp/connect` (one or all), `POST /api/mcp/disconnect`, `GET /api/mcp/tools?server=`, `POST /api/mcp/call`, `POST /api/mcp/config`.
Micro OS has an **MCP** app to connect servers, see their tools, and call them. A copy of the config with a placeholder key is in `mcp.json.example`.

## Micro v2.1 — automations, webhooks and metrics

* **Automations** (`src/automations.js`): timed rules at HH:MM on chosen weekdays — `pause`, `resume`, `mode`, `preset`, `chatMode`. Ticker runs in the service every 30 s; rules stored in `data/automations.json`. APIs: `GET/POST/DELETE /api/automations`, `POST /api/automations/run`.
* **Webhooks** (`src/webhooks.js`): POST JSON to your URLs on `settings.change`, `preset.change`, `pause`, `resume`, `chat.mode`, `watermark`, `automation.run`, `test`. Signed with `X-Micro-Signature: sha256=<HMAC-SHA256>`; retries twice; last 50 deliveries kept. APIs: `GET/POST/DELETE /api/webhooks`, `POST /api/webhooks/test`.
* **Metrics**: `GET /api/metrics` (JSON) and `GET /metrics` (Prometheus text).
* **Micro OS**: new **Automations** app to add/run/delete rules and manage webhooks.

## Micro v2.0 — full bot command pack

Micro now indexes **204 Ladybug bot commands** across both bot repos (Ladybug Mini + Ladybug Cloud Platform),
including the new packs:

* **Ladybug API fast tools** — `.lbdl`, `.lbmusic`, `.lbvideo`, `.lbsearch`, `.lblyrics`, `.lbtranscript`, `.lbai`, `.lbimage`, `.lbtts`, `.lbstatus`
* **Utility pack** — `.unit`, `.hash`, `.clock`, `.remind`, `.pick`, `.roll`, `.json`, `.jwt`, `.bmi`, `.tip`, `.note`, `.age`
* **Fun pack** — `.8ball`, `.wyr`
* All menu/ping/list flows are plain-text styled cards (no buttons), and the premium watermark is on by default.

## Android-safe defaults & WhatsApp ban safety (v2.2.1)

Plain replies are plain text: the core watermark is **off by default** (`watermark: ''`), the
default preset is **personal** (fast pacing, light limits), and `markStyle` is always `text`.
`applyWatermark` never adds a `contextInfo.externalAdReply` card to plain text, because some
Android WhatsApp builds hide the text or drop the bubble when a card is attached. Older
installs that saved the legacy `AI 🫆 LADYBUG MINI` watermark or `badge` style are migrated
to plain text on load.

Internal payload flags (`__noSplit`, `__noCard`, any `_`-prefixed key) are stripped in
`markSocket`, `humanizeSocket`, `premiummark.wrap` and `autopilot` before anything reaches
Baileys. Messages flagged `__noSplit` (menus, command indexes) skip burst splitting and pacing
and go out as one clean message.

`src/safeSend.js` adds an opt-in outbound safety layer: blocks `@broadcast` /
`status@broadcast` / `@newsletter`, strips media-less `caption`, non-interactive `footer` and
unapproved ad cards, paces sends per chat (1.2-2 s jittered gap, 20 msgs/min) and globally
(60 msgs/min), suppresses identical replies to the same chat within 60 s, and warns in logs
as daily volume grows. `src/messageParse.js` unwraps ephemeral/view-once/document-with-caption/
deviceSent/edited wrappers, extracts text from every Android message type, and resolves `@lid`
senders to phone JIDs via `participantAlt`/`remoteJidAlt`/`senderPn`/`lidMapping`. Both are
exported from `src/index.js` (`safeSend`, `messageParse`).

`src/premiummark.js` now defaults `pmEnabled` to `false`; a premium card is only produced when
the owner explicitly enables the premium mark. `src/autopilot.js` retries a failed send only
once and never retries reactions/deletes/edits. See `BAN_SAFETY.md` for the full guidance.

