# Frontend

Next.js (App Router) + React 19 + TypeScript + Tailwind CSS v4 + shadcn/ui.

See the repository root `../README.md` for full project instructions.

## Development

```bash
npm install
cp .env.example .env.local     # NEXT_PUBLIC_API_URL=http://localhost:8000
npm run dev
```

## Scripts

| Command          | Description                        |
| ---------------- | ---------------------------------- |
| `npm run dev`    | Start the dev server (port 3000)   |
| `npm run build`  | Production build                   |
| `npm run lint`   | ESLint                             |
| `npm run test`   | Vitest (once)                      |
| `npm run test:watch` | Vitest (watch)                 |

## Structure

- `src/app/` — App Router pages: `/` (dashboard), `/videos`, `/analytics`, `/settings` (placeholders)
- `src/components/` — app components and `ui/` (shadcn/ui)
- `src/lib/` — API client (`api.ts`), utilities