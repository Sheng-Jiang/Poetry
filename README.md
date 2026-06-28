# 声律华章 · Classical Chinese Poetry Rhythm & Metrics Inspector

A client-only web app that validates classical Chinese poetry (近体诗) against the
《平水韵》 rhyme/tone rules, and uses Gemini to turn modern prose or a mood into a
格律-compliant poem. All logic runs in the browser — no server.

## The intelligent input flow

There is a single smart input box. It reads what you type and steers you:

- **Free-form prose / a mood** (anything within the length limit) → offers to generate
  a poem in one of four forms (五绝 / 七绝 / 五律 / 七律) via an AI generate→verify→fix loop.
- **An exact 20 / 28 / 40 / 56 Chinese-character input** → recognized as a 五绝 / 七绝 /
  五律 / 七律 respectively, and instantly 格律-checked character by character.

A generated poem can be pushed back into the box for live re-checking, and a poem can be
re-written by the AI on request. Detection lives in `src/utils/intentDetector.ts`.

## Development

```bash
npm install        # also wires git hooks via the `prepare` script
npm run dev        # Vite dev server with HMR
npm run build      # typecheck (tsc -b) + production build → dist/
npm run lint       # oxlint
npm run typecheck  # tsc -b
npm run test       # rhythm-engine test suite (src/utils/testEngine.ts)
npm run check      # lint + typecheck + test (what CI runs)
```

## Automation

- **Git hooks** (`.githooks/`, wired automatically by `npm install`): `pre-commit` runs
  lint + typecheck; `pre-push` runs the engine tests. Bypass once with `--no-verify`.
- **CI / auto-deploy** (`.github/workflows/deploy.yml`): every push to `main` runs
  `npm run check`, builds, and deploys to Firebase Hosting (`poetry-500709.web.app`).

  One-time setup of the deploy secret:
  ```bash
  firebase init hosting:github      # easiest: creates the service-account secret for you
  ```
  Or manually: create a service account with the *Firebase Hosting Admin* role in the
  Google Cloud console, download its JSON key, and add it as a GitHub repo secret named
  `FIREBASE_SERVICE_ACCOUNT` (Settings → Secrets and variables → Actions).

- **Manual deploy** (fallback): `npm run build && firebase deploy --only hosting`.
  See `DEPLOY.md` for Firebase / Vercel / GitHub Pages details.

## Configuration

The Gemini API key is supplied at runtime (stored in `localStorage`), with a fallback to
`VITE_GEMINI_API_KEY` in a gitignored `.env`. No key is ever committed or proxied.
