# Open Bar Prep

A free course for the MPRE, the ethics exam most US states ask of new lawyers. Live at **https://openbarprep.com**.

24 chapters, 842 practice questions, 342 flashcards, four timed practice exams, three study plans, and all of it again as ten PDFs. Reading, questions, flashcards and downloads need no account. An account keeps your progress and lets you sit a timed exam on the site.

- **Found a mistake?** `CONTRIBUTING.md` says where to send it. Mistakes in the law matter most.
- **Licences:** the code is MIT; the course is CC BY-NC-SA 4.0. `NOTICE.md` says what neither covers (the ABA's rule text, names, fonts).
- **Not affiliated** with NCBE or the ABA. Study material, not legal advice.

## Run it

You need Node 24.

```bash
npm ci
cp .env.example .env.local     # the second block belongs in .env.secrets; without it the site runs signed out
npm run compile-content
npx next dev
```

With no keys at all the site runs signed out: the course, the questions, the flashcards and the PDFs all work. Accounts need a Supabase project (sign-in) and a Postgres database; `.env.example` lists every setting with a note, and `drizzle/` holds the database's tables. `npm run dev` is the same server with the database settings loaded from `.env.secrets`.

## Check it

```bash
npx tsc --noEmit
npm run lint
npm run validate-content          # the course files are whole and agree with each other
npm run check-content-compiled    # the compiled course is current
npm test                          # unit tests; no keys needed
npx playwright install chromium   # once, before the next line
npx playwright test               # browser tests; the account ones skip with no test login
```

## Where things are

| Folder | What |
|---|---|
| `courses/mpre/` | the course: `chapters/` (Markdown), `questions/` and `cards/` (YAML), `products/` (one-sheet, strategy, schedules, exam dates), `files/` (the ten PDFs), `compiled/` (written by a script, never by hand) |
| `src/app/` | the pages (Next.js) |
| `src/lib/content/` | reads the course files |
| `src/lib/study/` | plans, progress, flashcard timing, exam scoring |
| `src/lib/edge-cache.ts` | the hour-long copy of public pages |
| `scripts/` | compiling the course, building the PDFs, the checks before a deploy |
| `drizzle/` | the database's tables, step by step |
| `tests/`, `e2e/` | unit tests and browser tests |

## How the course is stored

- A chapter is one Markdown file. Its headings make the numbered sections (4.1.3), and questions and flashcards point at those numbers.
- A question carries its rule, its section, its four options, why the right one is right and why each wrong one is wrong.
- `npm run compile-content` turns it all into JSON, which is what the site reads. The JSON is saved with the code, and a check fails when it is out of date.

## The PDFs

```bash
npm run build-pdfs -- --out /tmp/pdfs            # all ten, several minutes
npm run build-pdfs -- --out /tmp/pdfs --only 01  # one
```

They are drawn by Chromium from the same course files, and need the tools `poppler` and `qpdf` on your computer. The look is in `scripts/pdf/print.css` and `scripts/pdf/brand.ts`.

## How it runs

Cloudflare Workers, through OpenNext. Accounts are Supabase; the database is Postgres behind Cloudflare Hyperdrive. `wrangler.jsonc` holds the live site's own settings: to run your own copy, change its name, its routes and its Hyperdrive id. Give your copy its own name and mark too (`NOTICE.md`).

Nothing in this project is a secret. Keys live in files that are never saved here and in the worker's own settings; `scripts/check-bundle-env.ts` stops a deploy that would carry one.
