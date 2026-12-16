# Architecture Overview

**LinkedIn Jargon Translator & Cringe-O-Meter** is a Chrome Manifest V3 extension built with **WXT**, **React 19**, and **TypeScript**. It operates entirely client-side with a Bring-Your-Own-Key (BYOK) integration against the Google Gemini 2.5 REST API.

---

## 1. System Overview

The extension is split into three isolated execution contexts that communicate exclusively through typed `chrome.runtime` / `chrome.tabs` message contracts and `chrome.storage.local`:

| Context | Entrypoint | Responsibility |
| :--- | :--- | :--- |
| **Content Script** | `entrypoints/content.tsx` | Observes LinkedIn's SPA feed DOM, extracts clean post text, mounts Shadow DOM React widgets (`components/RealityCheckWidget.tsx`), and responds to keyboard-shortcut commands. |
| **MV3 Service Worker** | `entrypoints/background.ts` | Stateless message router & API gateway. Reads settings/cache from `chrome.storage.local`, invokes Gemini 2.5 with strict JSON `responseSchema`, updates FIFO cache & session stats, and relays `Alt+Shift+T` shortcut commands to the active LinkedIn tab. |
| **Extension Popup** | `entrypoints/popup/App.tsx` | 320px dark-mode settings panel (API key management, connectivity test, roast tone & model selection, cache management), live **Feed Toxicity Meter**, and an offline **Demo Playground** (`utils/demoSamples.ts`). |

Shared logic lives under `utils/`:
- `utils/types.ts` — Shared TypeScript interfaces and discriminated-union message/response contracts.
- `utils/hash.ts` — Whitespace normalization and deterministic 53-bit `cyrb53` hashing for cache keys.
- `utils/storage.ts` — Defensive, schema-validated wrapper around `chrome.storage.local`.
- `utils/receipt.ts` — Zero-dependency offscreen HTML5 `<canvas>` renderer for 2x Retina (`1200px`) PNG receipts and clipboard formatting.
- `utils/demoSamples.ts` — Static offline LinkedIn templates for zero-API-key previewing.

---

## 2. Component & Module Data Flow

```mermaid
sequenceDiagram
    autonumber
    participant User
    participant DOM as LinkedIn DOM / Content Script
    participant Widget as RealityCheckWidget (Shadow DOM)
    participant BG as Background Service Worker
    participant Store as chrome.storage.local
    participant Gemini as Gemini 2.5 REST API

    User->>DOM: Scrolls feed or presses Alt+Shift+T
    DOM->>DOM: Debounced MutationObserver (400ms) + WeakSet check
    DOM->>Widget: Mounts shadow host <ljt-reality-check> (or triggers top visible post)
    User->>Widget: Clicks "Translate to Reality"
    Widget->>BG: chrome.runtime.sendMessage(TRANSLATE_POST)
    BG->>Store: Read settings + lookup FIFO cache (tone:cyrb53(text))
    alt Cache Hit (and !bypassCache)
        Store-->>BG: Cached TranslationResult
        BG->>Store: Increment session toxicity stats (non-fatal)
        BG-->>Widget: { ok: true, data, cached: true }
    else Cache Miss
        BG->>Gemini: POST :generateContent (responseSchema JSON + AbortController timeout)
        Gemini-->>BG: Strict JSON payload
        BG->>BG: Validate & clamp score (0-100), sanitize buzzwords
        BG->>Store: Write FIFO cache (max 200) & update stats via Promise.allSettled
        BG-->>Widget: { ok: true, data, cached: false }
    end
    Widget-->>User: Renders Reality Check card (+ Copy Roast / Save Receipt PNG)
```

### Live Popup Synchronization
- The popup hydrates settings, cache count, and session stats on mount from `chrome.storage.local`.
- A `chrome.storage.onChanged` listener keeps the **Feed Toxicity Meter** and **Cached Translations** counter synchronized in real time whenever the background service worker records a decoded post.
- The **Offline Demo Playground** renders pre-baked `TranslationResult` objects directly inside the popup and reuses `utils/receipt.ts` for live PNG export without touching `background.ts` or Gemini.

---

## 3. Security & Permissions Breakdown

Configured in `wxt.config.ts` and compiled into `.output/chrome-mv3/manifest.json`:

| Manifest Field | Value | Rationale |
| :--- | :--- | :--- |
| `permissions` | `["storage"]` | Stores user BYOK settings, the 200-entry FIFO cache, and session stats locally in `chrome.storage.local`. No `tabs`, `cookies`, or `history` permissions are requested. |
| `host_permissions` | `https://www.linkedin.com/*`, `https://generativelanguage.googleapis.com/*` | Restricts content script injection strictly to LinkedIn and outbound network calls strictly to Google's Gemini REST endpoint. |
| `web_accessible_resources` | `content-scripts/content.css` (`use_dynamic_url: true`) | Allows WXT's `createShadowRootUi` (`cssInjectionMode: 'ui'`) to load scoped widget styles inside Shadow DOM on LinkedIn only. |
| `commands` | `translate-top-post` (`Alt+Shift+T`) | Triggers translation of the first visible LinkedIn post in the active viewport. |

### Privacy & CSP Guarantees
- **BYOK Credential Handling**: The Gemini API key never leaves the browser except in the `x-goog-api-key` HTTP request header sent over HTTPS to `generativelanguage.googleapis.com` (never placed in URL query strings).
- **Zero Backend / Zero Telemetry**: No third-party analytics, proxy servers, or remote scripts exist.
- **MV3 CSP Compliance**: All icons are inline SVGs, receipt PNGs are rendered via native HTML5 `<canvas>`, and production builds contain zero inline scripts or `eval`.
- **Style Isolation**: Shadow DOM (`:host { all: initial }`) prevents LinkedIn's global CSS rules and `html { font-size: 62.5% }` reset from leaking into extension UI, and ensures widget CSS cannot alter LinkedIn's page layout.

---

## 4. Failure-Handling & Resilience Notes

1. **Ephemeral MV3 Service Worker**: Chrome terminates idle service workers aggressively. Because `entrypoints/background.ts` holds zero mutable in-memory state, every restart resumes seamlessly from `chrome.storage.local`.
2. **Network Timeouts & HTTP Error Mapping**:
   - All `fetch` calls use `AbortController` timeouts (`25s` for translation, `12s` for API key tests).
   - `401`/`403` and invalid-key `400` responses map to `INVALID_API_KEY`; `429` maps to `RATE_LIMITED` with a suggestion to switch to `gemini-2.5-flash-lite`; `SAFETY`/`RECITATION` finish reasons surface a dedicated user-facing message.
3. **Non-Fatal Persistence**: Cache writes and session-stat updates run inside `Promise.allSettled` and `try/catch` blocks so storage quota pressure never causes a completed translation to fail. Corrupted or partial storage entries are filtered out and fall back to typed defaults.
4. **SPA & Context Invalidation Safety**:
   - `entrypoints/content.tsx` guards against `null` `document.body` (deferring to `DOMContentLoaded`), detached nodes (`isConnected`, `parentNode`), nested repost containers (`.closest()`), and invalidated extension contexts (`ctx.isInvalid`).
   - `RealityCheckWidget` tracks mount state via `isMountedRef` so in-flight async responses never update unmounted React trees during fast LinkedIn navigation.
   - `background.ts` wraps `sendResponse` in a `safeSend` helper so closed tabs or popups never throw unhandled errors when async promises settle.
