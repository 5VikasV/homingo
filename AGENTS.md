<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Verification

- `npm test`, `npm run typecheck`, `npm run check:adversarial`, `npm run build`.
- Browser suite against an isolated production server (safe while `next dev` runs, because Next 16 dev output lives in `.next/dev`): `npx next start --hostname 127.0.0.1 --port 3100`, then `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3100 npx playwright test`.
- Browser specs depend on `data-testid`s, exact accessible names (mode tabs use `aria-label`) and literal copy such as `CONTROLLED INVESTIGATION COMPLETE`; visible copy must never contain the words trial, demo, fake, codex or chatgpt.
- Product UI shares tokens (`--ns-*` in `src/app/globals.css`) and guidance primitives (`src/components/product/ui.tsx`). The landing page (`src/app/page.tsx`, `src/components/landing/*`) is intentionally separate.
