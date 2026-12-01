# TruthSEO — Run Locally (Node 20 / 22 / 26)

## Fixed behavior
- The app now uses Node’s built-in `node:sqlite` on Node 26, so Visual Studio / node-gyp is NOT required for SQLite.
- `better-sqlite3` is an optional fallback only. A native-build warning for it is safe to ignore on Node 20/22/26 when using this build.
- `START_WINDOWS.bat` only starts the app. It does not install dependencies.

## Windows PowerShell — clean steps

```powershell
# Extract this ZIP, then:
cd truthseo
node -v          # Node 20.x, 22.x or 26.x all supported
Remove-Item -Recurse -Force node_modules -ErrorAction SilentlyContinue
npm ci
npm start
```

Open:

```text
http://127.0.0.1:4000
```

Then run an audit/crawl or use demo target.

## If you see “Cannot find package 'express'”
It means `npm ci` was not completed successfully. Run:

```powershell
npm ci
npm start
```

Or just double-click `START_WINDOWS.bat` AFTER `npm ci` succeeds.

## If npm shows `gyp ERR! find VS`
With this fixed package the app should still work on Node 26 because it uses built-in `node:sqlite`. If your npm is configured to fail on optional dependency scripts, run:

```powershell
npm ci --omit=optional
npm start
```

> **Note for `npm run build` / `npm test` on Windows:** If you used `--omit=optional`, install the platform-native Vite/Rollup optional packages without saving to `package.json`:
> ```powershell
> npm install --no-save @rollup/rollup-win32-x64-msvc @esbuild/win32-x64
> ```

If you still cannot open the dashboard, use the standalone Python edition:

```powershell
python truthseo_app.py
```

No npm, no pip, no compiler required. Open the printed URL (default http://127.0.0.1:4000).

## Notes
- Demo users: owner@example.com / agency@truthseo.io / dev@example.com — password `TruthSEO!2026`
- Fresh ZIP = fresh local SQLite DB in `data/truthseo.db`; live audits are not included.
- If you change frontend code: `npm run build`, then `npm start`.

## OmniSEO Unified Intelligence (new in v4.6)
New tab: **OmniSEO Command Deck** — reverse-engineered from the reference "Universal AI SEO Operating System", rebuilt natively with TruthSEO's honesty model (MEASURED / HEURISTIC / NOT CONNECTED badges — nothing is faked):

- **Live, no key required:** unified page inspect (line-numbered <head> linter, image alts, heading hierarchy, JSON-LD dumper, E-E-A-T 4-pillar & helpful-content scoring, security headers→MITRE, AI-bot robots matrix, sitemap explorer), scraper studio (markdown/metadata/headings/links/images/CSS selector), TLS & redirect radar, RDAP + DNS-over-HTTPS domain intel (registrar, age, SPF, DMARC), CrossRef citation verifier, API endpoint scanner with RFC 8594 Sunset detection, service registry with opt-in live sweep, Disavow file generator.
- **Key-gated (official Google APIs, never simulated):** PageSpeed Insights v5 + CrUX 40-week history. Set env vars before `npm start`:
  - `PAGESPEED_API_KEY` — free, 25,000 queries/day (enables PSI + CrUX)
  - `CRUX_API_KEY` — only if you use a separate key with Chrome UX Report API enabled
  - Copilot keys: `OPENROUTER_API_KEY` or `GEMINI_API_KEY` or `OPENAI_API_KEY` (else a clearly-labelled keyless tier / built-in rule-based strategist is used)
- Keys can also be pasted into **OmniSEO → Settings** at runtime — stored in server RAM only, never written to disk, never returned by the API.
- E-E-A-T / helpful content / cannibalization / question matrix are deterministic heuristics and are labelled as such in the UI. Backlink DR, GSC rank tracking, brand sentiment and search volumes remain **NOT CONNECTED** until you attach Ahrefs/DataForSEO/GSC providers — the app will not invent them.
