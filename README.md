# LinkedIn Jargon Translator & Cringe-O-Meter

> A privacy-first Chrome Manifest V3 extension that translates LinkedIn humblebrags, broetry, and corporate jargon into plain English — complete with a 0–100 Cringe-O-Meter, one-line roasts, and shareable 2x Retina "Reality Receipt" PNGs.

Built with **WXT**, **React 19**, **TypeScript**, and the **Google Gemini 2.5 REST API** (BYOK — Bring Your Own Key).

---

## Key Features

- **Inline Reality Check Cards**: Injects a dark-slate **"Translate to Reality"** pill directly below LinkedIn feed posts without disturbing LinkedIn's layout.
- **Structured AI Decoding**: Uses Gemini's JSON `responseSchema` to return:
  - **Plain-English Translation** (1–2 sentences stripping away fluff and engagement bait)
  - **Cringe Score (0–100)** with color-coded severity badges (Green `0–30`, Amber `31–65`, Red `66–100`)
  - **One-Line Roast** exposing the post's underlying intent
  - **Detected Buzzwords** rendered as `#hashtag` chips
- **Customizable Roast Intensity & Model**: Switch between `Mild & Dry`, `Brutal Reality`, and `Passive-Aggressive HR`, and choose `gemini-2.5-flash` (default) or `gemini-2.5-flash-lite` (higher free-tier throughput).
- **Shareable Reality Receipts & Clipboard Copy**: One-click **Copy Roast** and zero-dependency **Save Receipt PNG** export rendered at 2x Retina (`1200px`) via an offscreen HTML5 `<canvas>`.
- **Live Feed Toxicity Meter**: Tracks posts decoded and running average cringe score in the extension popup, updating live via `chrome.storage.onChanged`.
- **BYOK & Zero Backend**: Your Gemini API key is stored locally in `chrome.storage.local` and sent only to `generativelanguage.googleapis.com` via the `x-goog-api-key` header.

---

## Architecture

```mermaid
flowchart LR
    subgraph LinkedIn["LinkedIn Web App (linkedin.com)"]
        DOM["Feed DOM & Infinite Scroll"]
        OBS["Debounced MutationObserver (400ms) + WeakSet"]
        SHADOW["Shadow DOM Host (ljt-reality-check)"]
        WIDGET["RealityCheckWidget (React + Offscreen Canvas PNG)"]
        DOM --> OBS --> SHADOW --> WIDGET
    end

    subgraph Extension["Chrome MV3 Extension"]
        POPUP["Settings Popup (App.tsx · 320px)"]
        BG["Background Service Worker (background.ts)"]
        STORE[("chrome.storage.local\nSettings · 200-Entry FIFO Cache · Stats")]
    end

    GEMINI["Gemini 2.5 REST API\n(responseSchema JSON Mode)"]

    WIDGET -- "TRANSLATE_POST" --> BG
    BG -- "TranslatePostResponse" --> WIDGET
    POPUP -- "TEST_API_KEY" --> BG
    BG -- "TestApiKeyResponse" --> POPUP
    POPUP <--> STORE
    BG <--> STORE
    BG -- "HTTPS POST + AbortController Timeout" --> GEMINI
    GEMINI -- "Strict JSON Payload" --> BG
```

---

## Engineering Decisions

### 1. Shadow DOM Isolation (`createShadowRootUi` + `cssInjectionMode: 'ui'`)
LinkedIn's global stylesheet aggressively resets base typography (including `html { font-size: 62.5% }`) and applies broad utility rules. Mounting each widget inside an isolated Shadow DOM root with `:host { all: initial }` and explicit `px` sizing guarantees zero style bleed in either direction — LinkedIn never breaks the widget, and the widget never alters LinkedIn's layout.

### 2. Infinite-Scroll Resilience (`MutationObserver` + `WeakSet`)
LinkedIn dynamically recycles and appends feed items as you scroll. A 400ms debounced `MutationObserver` scans for `.feed-shared-update-v2` and fallback URN containers, skips nested repost containers using `.closest()` ancestry checks, ignores posts shorter than 40 characters, and tracks processed DOM nodes in a `WeakSet<Element>` so garbage collection stays automatic with zero memory leaks.

### 3. Ephemeral-Safe MV3 Service Worker & Bounded FIFO Cache
Chrome Manifest V3 service workers are terminated after short idle windows, so relying on in-memory Maps loses state on restart. Instead, the background worker is completely stateless: settings, session toxicity stats, and a **200-entry FIFO translation cache** all live in `chrome.storage.local`. Cache keys combine the active roast tone with a fast deterministic 53-bit `cyrb53` hash of whitespace-normalized post text, making repeat clicks and feed re-renders instantaneous without burning API quota.

### 4. Defensive Runtime & Network Hardening
- **Request Timeouts**: All Gemini API calls use `AbortController` timeouts (`25s` for translation, `12s` for key validation) so stalled connections never leave the UI hanging.
- **Schema & Storage Validation**: Every Gemini response and cached storage entry is validated before use; non-fatal cache/stats writes run under `Promise.allSettled` so storage quota issues never block a completed translation.
- **SPA Safety**: Content script DOM queries, `document.body` observation, and async React state updates guard against detached nodes and invalidated extension contexts.

### 5. Zero-Dependency Canvas Receipt Export (MV3 CSP Compliant)
Rather than pulling in heavy DOM-to-image libraries that often conflict with MV3 Content Security Policy or Shadow DOM boundaries, `utils/receipt.ts` renders the Reality Receipt directly onto an offscreen HTML5 `<canvas>` with custom word-wrapping and pill layout logic, exporting a crisp 2x Retina PNG locally.

---

## Project Structure

```text
linkedin-jargon-translator/
├── wxt.config.ts                     # WXT + React + Manifest V3 permissions & host rules
├── entrypoints/
│   ├── background.ts                 # MV3 service worker (Gemini REST API, timeouts, FIFO cache)
│   ├── content.tsx                   # LinkedIn DOM observer & Shadow DOM widget mounting
│   └── popup/
│       ├── index.html                # Popup HTML entry
│       ├── main.tsx                  # React root mount
│       ├── App.tsx                   # 320px dark-mode settings & Feed Toxicity Meter
│       └── style.css                 # Popup styles
├── components/
│   └── RealityCheckWidget.tsx        # Inline pill button, skeleton loader, Reality Check card
├── assets/
│   └── content.css                   # Shadow DOM stylesheet (bundled via cssInjectionMode: 'ui')
└── utils/
    ├── types.ts                      # Shared TypeScript contracts & runtime message types
    ├── hash.ts                       # Deterministic 53-bit cyrb53 hashing & text normalization
    ├── storage.ts                    # Typed chrome.storage.local wrapper (settings, cache, stats)
    └── receipt.ts                    # Offscreen HTML5 Canvas 2x Retina PNG receipt generator
```

---

## Local Build & Load Unpacked

### Prerequisites
- **Node.js** 18+ and **npm**
- A free **Google Gemini API key** from [Google AI Studio](https://aistudio.google.com/apikey)

### 1. Install Dependencies
```bash
npm install
```

### 2. Typecheck & Build for Production
```bash
npm run compile
npm run build
```
This outputs the Manifest V3 Chrome bundle to `.output/chrome-mv3/`.

*(For live-reload development, run `npm run dev`.)*

### 3. Load Unpacked in Chrome
1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the `.output/chrome-mv3` directory.
4. Click the extension icon in your toolbar, paste your Gemini API key, click **Test Key**, and hit **Save Settings**.
5. Open [linkedin.com](https://www.linkedin.com/) and click **Translate to Reality** beneath any feed post.
