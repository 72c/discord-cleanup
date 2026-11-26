<div align="center">

<img src="docs/images/icon.png" width="84" height="84" alt="Discord Cleanup icon">

# Discord Cleanup

**Bulk leave servers, prune friends, clear DMs and delete your own messages — from one small browser popup.**

[![Manifest V3](https://img.shields.io/badge/manifest-v3-5b5bd6?style=flat-square)](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
[![Chrome and Edge 111+](https://img.shields.io/badge/chrome%20%7C%20edge-111%2B-5b5bd6?style=flat-square)](#requirements)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-5b5bd6?style=flat-square)](#development)
[![MIT License](https://img.shields.io/badge/license-MIT-5b5bd6?style=flat-square)](LICENSE)

[Install](#install) · [Features](#features) · [How it works](#how-it-works) · [Safety](#safety) · [FAQ](#faq)

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png">
  <img src="docs/images/hero-light.png" width="820" alt="The Discord Cleanup popup. Left: the Servers tab with three servers selected and a Leave 3 servers button. Right: the Messages tab set to list files and images in one direct message.">
</picture>

</div>

<br>

> [!WARNING]
> Automating a user account is against Discord's Terms of Service and can get an account limited or disabled. Discord Cleanup paces itself carefully and only touches your own data, but the risk is real and it is yours. **Deleted messages cannot be recovered.**

## Features

| Tool | What it does |
| --- | --- |
| **Servers** | Mass leave, shown in your own sidebar order and grouped into your own folders. Servers you own are protected, and you can **lock** any server so bulk selection can never touch it. |
| **Friends** | Unfriend, block, decline incoming requests, cancel sent ones, unblock. Requests Discord flagged as spam are badged and can all be declined in **one** API call. Optional mutual-server scan. |
| **Direct messages** | Pick conversations, pick what to clear and how far back, and read a one-sentence summary of exactly what will happen. Clears several DMs in one run, or closes them outright. |
| **Messages** | Targeted deletion in a DM, a channel, or a whole server, in three steps — where, what, how far back. Every advanced filter is one click away under **Fine tuning**. Preview before deleting. |
| **Activity** | Live progress, pause and stop, full logs, and CSV/JSON export of every run. |

Also:

- **Nothing to configure.** No token to paste, no password — it picks up the session from your open Discord tab.
- **Runs in the background.** Jobs live in the extension's service worker, so closing the popup does not stop a run.
- **Light and dark themes**, following your system by default.
- **No build step, no dependencies.** Plain JavaScript modules and one stylesheet.

<details>
<summary><b>More screenshots</b></summary>
<br>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/tools-dark.png">
  <img src="docs/images/tools-light.png" width="820" alt="Left: the Direct messages tab with two conversations selected and the files-and-images preset chosen. Right: the Activity tab showing a running deletion job with a progress bar and its live log.">
</picture>
</details>

## Install

Discord Cleanup is not on the Chrome Web Store; you load it straight from this repository.

1. **Download** the code — either `git clone https://github.com/72c/discord-cleanup.git`, or **Code → Download ZIP** above and unzip it.
2. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder that contains `manifest.json`.
4. Open [discord.com/app](https://discord.com/app) in a tab and let it finish loading.
5. Click the Discord Cleanup icon in the toolbar. (Pin it from the puzzle-piece menu to keep it visible.)

The header shows **Connected** once it has picked up your session. If it says **Not connected**, reload your Discord tab.

**Updating:** pull or download the new version, then press the reload icon on the extension's card in `chrome://extensions`.

## How it works

### Connecting

Discord Cleanup never asks for a password or a token. It watches the `Authorization` header on the API calls Discord's own web client makes in your tab, keeps that value in `chrome.storage.session` (memory only, cleared when the browser closes), and uses it for its own requests.

It only ever talks to Discord: API requests go to `discord.com`, and avatars and server icons load from Discord's image CDN. There is no backend, no analytics and no telemetry. **Settings → Forget session** drops the token immediately.

### Message filters

Step 1 picks a DM, a single server channel, or a whole server. Steps 2 and 3 are preset chips — *Everything / Text only / Files & images / Links* and *Any time / 30+ days / 6+ months / A year or more* — plus whose messages count. A chip writes the same filter object the fine controls edit, so the two never drift apart: change something by hand and the matching chip simply reads **Custom**.

<details>
<summary><b>Everything under Fine tuning</b></summary>
<br>

- **Content** — contains, does not contain, or a regular expression with flags.
- **Length** — minimum and maximum characters.
- **Attachments** — must carry links, embeds, files, images, video, audio or stickers; with-files-only or without-files-only; the same for embeds.
- **Exact window** — sent after / before a date, or raw message-ID bounds (IDs win over dates).
- **Limits** — newest or oldest first, and a hard stop after *N* messages.
- **Strategy** — Discord's search index (fast) or a full history walk (thorough, slower, single channel only).
- **Pinned and system messages** — excluded unless you include them.

**Count** is a single read-only request that tells you how big the job is. **Preview** runs the whole search and lists what it would delete without touching anything. Preview is on by default.

</details>

### Staying inside the rate limits

Every request goes through one client that tracks Discord's per-bucket rate-limit headers, honours `retry_after` on 429 responses (including global ones), and holds a minimum gap plus random jitter between calls. Pick a preset in **Settings → Pacing**, or set each delay yourself:

| Preset | Min gap | Between actions | Between deletes | Jitter |
| --- | ---: | ---: | ---: | ---: |
| Cautious | 900 ms | 1.8 s | 2.2 s | 0–600 ms |
| **Balanced** *(default)* | 400 ms | 1.0 s | 1.2 s | 0–300 ms |
| Brisk | 220 ms | 550 ms | 650 ms | 0–150 ms |

Jobs can be paused and stopped, and only one runs at a time.

## Safety

- **Preview first.** Message runs start in preview mode, on by default.
- **Type to confirm.** Bulk actions past a threshold you choose (default 10 items) make you type a word before they run.
- **Protected by default.** Servers you own are excluded from leaving; pinned messages are excluded from deleting.
- **Locks.** Lock any server and it cannot be selected, not even by *Select all*.
- **One confirm sheet.** Every destructive action lists its targets before anything happens.

## FAQ

<details>
<summary><b>Can this get my account banned?</b></summary>
<br>
It can. Discord does not allow automating user accounts. The default pacing stays well inside Discord's published rate limits, but that is not a guarantee against enforcement. Keep runs modest, and only use it on an account you are prepared to risk.
</details>

<details>
<summary><b>Can I get deleted messages back?</b></summary>
<br>
No. Deletion goes through Discord's own API and is permanent. Use <b>Preview</b> and <b>Count</b> first.
</details>

<details>
<summary><b>Why does it say "Not connected"?</b></summary>
<br>
It has not seen an API request from Discord yet. Open or reload <a href="https://discord.com/app">discord.com/app</a> in a tab and wait for it to finish loading; the header switches to <b>Connected</b> on its own.
</details>

<details>
<summary><b>Some messages were not found by the search.</b></summary>
<br>
Discord's search index lags on large servers and some servers disable search for members. Switch <b>Fine tuning → Strategy</b> to <b>Walk history</b>, which reads every message in a channel in order.
</details>

<details>
<summary><b>Does it work in Firefox?</b></summary>
<br>
No. It relies on Chromium's MV3 service workers and <code>chrome.storage.session</code>. Chrome and Edge are supported; other Chromium-based browsers at version 111 or newer should work too.
</details>

## Development

There is no build step. Edit a file, then press reload on the extension's card in `chrome://extensions` and reopen the popup.

```
manifest.json
popup.html                  the popup page
styles/popup.css            the whole design system: tokens, light and dark themes
src/
├── bg/                     service worker
│   ├── background.js       credentials, request routing, job supervision
│   ├── api.js              HTTP transport and rate limiting
│   ├── discord.js          endpoints, sidebar folders, the message finder
│   ├── jobs.js             job engine: pause, cancel, log, persist
│   └── settings.js         preferences and pacing presets
├── panel/                  the popup UI
│   ├── app.js              shell: header, tabs, live updates
│   ├── theme.js            sets the theme before first paint
│   ├── ui.js               components
│   ├── list.js             the selectable-list engine
│   └── screens/            servers, friends, conversations, messages, activity, settings
└── lib/                    shared, environment-agnostic helpers
assets/                     toolbar icons
docs/images/                README images
```

Every colour in the UI is a token on `:root` in [`styles/popup.css`](styles/popup.css), redefined under `[data-theme="dark"]`, so re-theming means editing one block.

### API notes

Endpoint behaviour is checked against the community API reference at [docs.discord.food](https://docs.discord.food/). Three details shape the build:

- `guild_folders` on the deprecated `GET /users/@me/settings` doubles as the sidebar **order**: an entry with a null id and a single guild is that guild's position, not a folder. The flattened id list is used for ordering, and only multi-guild entries are drawn as folders.
- Relationship type **5 (implicit)** is an affinity record Discord keeps for ranking, not a friend, so it is filtered out.
- `DELETE /users/@me/relationships` bulk-removes **incoming requests only**, optionally narrowed to spam or ignored senders — which is why clearing spam is one request instead of one per person.

### Known limits

- **Folders** rely on that deprecated settings endpoint. Newer clients store the same data in a protobuf blob, so on some accounts it returns nothing and the server list falls back to alphabetical order. Everything else still works.
- **Message search** depends on Discord's search index, which some servers disable for members and which lags on large guilds. The *Walk history* strategy does not.

## Requirements

Chrome, Edge or another Chromium-based browser, version 111 or newer.

## Disclaimer

Discord Cleanup is an independent project. It is not affiliated with, endorsed by, or sponsored by Discord Inc. "Discord" is a trademark of Discord Inc. and is used here only to describe what the extension works with.

## License

[MIT](LICENSE)
