# Helping

The most useful thing you can send is a mistake in the course.

**A mistake in the law, a question with two right answers, a typo.** Open an issue, or write to hello@openbarprep.com. Say which chapter, question or card (copy its first line), what it says, and what the rule says. A link to the rule helps.

**A change to the course text.** Edit the files in `courses/mpre/` (never `compiled/`, which is written by a script), then run:

```bash
npm run compile-content
npm run validate-content
npm test
```

- Say it in your own words. Do not paste from a commercial prep course, a treatise, or another website.
- Quote a rule only as far as the lesson needs, and name it.
- The course teaches the ABA Model Rules and the Model Code, not one state's version.
- Section numbers do not move: questions and flashcards point at them.

**A change to the code.** Open an issue first if it is more than a small fix. `npx tsc --noEmit`, `npm run lint` and `npm test` should pass.

**What you send** is published under the project's licences: MIT for code, CC BY-NC-SA 4.0 for the course (`NOTICE.md`).
