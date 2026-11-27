# BEACON — AI Business Agent & Intelligent Spatial Workspace

**Tagline:** *Your Business. Intelligently Connected.*

BEACON combines a modular 2D AI Business Workspace (Chat, Agent Studio, Hybrid RAG Knowledge Hub, SSRF-Protected Web Crawler, Dataset Hub, Grounded Research, Tasks & Approval Workflows, Google Drive & Gmail Integrations, Media & Live Voice Studio) with an **XR Blocks (`0.24.0`) + Three.js (`0.186.0`)** 3D Spatial Command Center.

## Architecture

- **Frontend (Vanilla TypeScript, Tailwind CSS v4 overlay, XR Blocks 3D):**
  - `index.html` — Pre-paint theme bootstrap (`dark` / `light` / `system` via `localStorage` & `prefers-color-scheme`) to prevent theme flash.
  - `src/index.ts` — Application entry initializing `BeaconSpatialScene` (`xb.Script`), `beaconStore`, and `BeaconShell`.
  - `src/xr/BeaconSpatialScene.ts` — 3D BEACON Core Tower hologram + spatial `xb.UICard` command & workspace telemetry panels.
  - `src/ui/BeaconShell.ts` — Responsive 2D workspace shell with collapsible sidebar, `Ctrl+K` live-filtered command palette, theme switcher, Google Sign-In, Context Inspector, and Spatial XR toggle.
  - `src/state/beaconStore.ts` — Central application store with IndexedDB local persistence (`src/utils/localDb.ts`), optional Cloud Firestore sync, and sign-out hook cleanup across panels.
  - `src/panels/*.ts` — Modular workspace panels covering Overview, Chat, Agents, Agent Studio, Knowledge Hub, Web Crawler, Dataset Hub, Research, Tasks & Workflows, Projects, Google Workspace Integrations, Models & Providers, Media & Live Voice Studio, API Docs, Analytics & Logs, and Settings.
- **Backend (`server.ts`, Express 5 + Vite 8 + WebSocket):**
  - Exports `createBeaconApp()` and gates `startServer()` when `VITEST=true` for isolated API testing.
  - Server-side `@google/genai` proxy routes (`/api/v1/chat/stream`, `/api/v1/agents/generate-config`, `/api/v1/rag/embed`, `/api/v1/research/run`, `/api/v1/media/*`, `/ws/live`).
  - SSRF-protected web crawler (`/api/v1/crawler/fetch` using `src/server/ssrf.ts`) with IPv4/IPv6/IPv4-mapped hex blocking, DNS resolution validation, redirect revalidation, content-type allowlist, and optional `robots.txt` checks.
  - Live dataset discovery (`/api/v1/datasets/search`) querying Hugging Face, GitHub, and World Bank APIs.
- **Security & Integrations:**
  - **Prompt Injection Defense:** Retrieved RAG chunks are placed inside `<untrusted_evidence>` blocks in conversation `contents`, separate from the trusted `systemInstruction`.
  - **XSS Sanitization:** Markdown responses pass through `renderMarkdownSafe` + `sanitizeRenderedHtmlFragment` (`src/utils/dom.ts`), stripping dangerous tags (`<script>`, `<svg>`, `<iframe>`, etc.), event handlers, and unsafe URIs.
  - **Firebase Auth & Firestore Rules:** `firestore.rules` enforces strict `ownerId` isolation and append-only `audit_logs`, backed by `localDb.ts` IndexedDB fallback when Cloud Firestore is not provisioned.
  - **Google Workspace (Drive & Gmail):** Client-side OAuth access tokens kept strictly in memory with explicit confirmation modals prior to Drive uploads or Gmail sends.

## Environment Variables

Declare these in your environment or `.env` (never commit secrets):

- `GEMINI_API_KEY` — Server-side Gemini API key used exclusively by `server.ts` and `/ws/live`.
- `PORT` — Express + Vite server port (defaults to `3000`).

## Development & Verification

```bash
npm install
npm run dev                     # Starts Express + Vite + WS server on port 3000
npm run lint                    # TypeScript type-check (tsc --noEmit)
npm run build                   # Vite production bundle
npm run test                    # Runs Vitest suite (SSRF, DOM XSS, RAG, Express API, Firestore rules)
npx eslint firestore.rules      # Validates Firestore security rules
```

## Known Limitations

- **Cloud Firestore Provisioning:** `firebase-applet-config.json` points to project `gen-lang-client-0255849452`, where the default Firestore database is not provisioned in GCP. BEACON detects this cleanly via `testFirestoreConnection()` and persists workspace state locally in browser IndexedDB without failing or throwing offline errors.
- **Paid-Tier Media Models:** `gemini-nano-banana-2.1`, `gemini-3-pro-image`, `gemini-omni-1.2-flash`, `gemini-4-neon`, `lyria-3-clip-preview`, and `lyria-3-pro-preview` require a billing-enabled/paid-tier Gemini API key in `GEMINI_API_KEY` and return structured HTTP 403/429 guidance if unavailable on a standard key.
- **Optional Local Ollama:** `/api/v1/providers/ollama-check` probes `127.0.0.1:11434` and reports unavailable cleanly when Ollama is not installed locally.
