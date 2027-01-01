/**
 * One short line in the worker's logs when the server swallows an error
 * (December audit, BE-15).
 *
 * The server code catches a failed save or a failed read and carries on: the
 * reader gets `{ ok: false }` or a page without its numbers, which is right.
 * Until now nothing was written down, so a database that refused every save
 * left no trace anywhere. Each of those catches now calls `logError`, and
 * Workers Logs keeps the line (`observability` in `wrangler.jsonc`).
 *
 * What a line holds: a fixed tag, the name of the action (a fixed word the
 * caller writes, never a value from the request), the error's name, its
 * code when that is one short fixed word, and the error's message. Nothing
 * else is ever read off the error: not its stack, not the query or the
 * parameters a database error carries.
 *
 * One error is looked behind. The query builder (drizzle) wraps every
 * database error in one of its own, whose message is the whole question and
 * every value sent with it ("Failed query: insert ... params: ..."), which is
 * the request body. That message is never written. The database's own error
 * is the wrapper's `cause`, and the line is about that one (`behindWrapper`).
 *
 * What a line never holds: an email, a password, a token, a cookie, a user
 * id or a request body. The caller cannot hand any of those in (there is no
 * parameter for them), and the message, the one free text, goes through
 * `scrub` first, because a database or a sign-in service can quote what it
 * was sent ("invalid input syntax for type uuid: ...").
 *
 * No imports, on purpose: the worker's own entry (`src/lib/edge-cache.ts`)
 * uses this too, and it is bundled outside Next.
 */

/** The fixed tag every line starts with. Search the logs for this. */
export const LOG_TAG = "[obr-error]";

/** The longest message kept. A line is a note, not a dump. */
const MAX_MESSAGE = 200;

/** The longest action or error name kept. */
const MAX_NAME = 60;

/** How much of a message is read at all. The rest is dropped unread. */
const MAX_READ = 10_000;

/**
 * What `scrub` puts where something was taken out. One word for all of it:
 * the line says that something was there, never what kind of secret.
 */
const REMOVED = "[removed]";

/**
 * The first `MAX_READ` characters, cut back to the last gap between words,
 * so the cut never leaves half an address or half an id as the last word.
 */
function head(text: string): string {
  if (text.length <= MAX_READ) return text;
  let end = MAX_READ;
  while (end > 0 && !/\s/.test(text[end - 1])) end--;
  return text.slice(0, end);
}

/**
 * Whole messages known to be harmless, kept as they are. Each is a fixed
 * sentence with no value in it, matched as a whole message, so nothing can
 * ride along. Without this list a word in them ("Token:", "auth_user:",
 * "Bearer") would be read as a label with a secret after it.
 */
const SAFE_WHOLE: ReadonlySet<string> = new Set([
  // The sign-in service's fixed words (`@supabase/auth-js`).
  "Invalid Refresh Token: Refresh Token Not Found",
  "Invalid Refresh Token: Already Used",
  "Invalid Refresh Token: Session Expired",
  "This endpoint requires a Bearer token",
  // This site's own database function (`drizzle/0007_app_role.sql`).
  "app.delete_auth_user: delete the app.profiles row first",
  // Supabase's pooler when every seat is taken.
  "MaxClientsInSessionMode: max clients reached - in Session mode max clients are limited to pool_size",
]);

/** The words after which a database prints a name in double quotes. */
const NAME_WORD =
  /^(relation|table|column|constraint|index|schema|function|role|type|database|sequence|extension)$/i;

/** A name in double quotes, as a database prints it, with a closing mark or none. */
const QUOTED_NAME = /^"[A-Za-z_][A-Za-z0-9_.]{0,62}"[.,;:)]?$/;

/** The only apostrophes kept: don't, it's, we're, I've, we'll, I'd, I'm. */
const CONTRACTION = /^[A-Za-z]+['\u2019](t|s|re|ve|ll|d|m)[.,;:!?)]{0,3}$/i;

/** One opening bracket in front and up to three closing marks behind are not part of a word. */
const AROUND = /^[(\[]?|[)\].,;:!?]{0,3}$/g;

/** Letters and digits in pieces joined by one of . _ - /  ("not-null", "app.profiles", "22P02"). */
const WORDISH = /^[A-Za-z0-9]+([._\-/][A-Za-z0-9]+)*$/;

/** A type with its size: "varying(64)". */
const SIZED = /^[A-Za-z]+\(\d{1,6}\)[.,;:]?$/;

/** A count, a time, a version: "37", "10:30", "1,000", "0.5", "50%". */
const NUMBER = /^[+-]?\d+([.,:]\d+)*%?$/;

/**
 * A number address with a port or none: "127.0.0.1:5432". Each of its four
 * parts is 255 at most, so twelve digits of a card or a phone written with
 * dots ("851.516.430.774") are not taken for one.
 */
const IPV4_SHAPE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(:\d{1,5})?[)\].,;:]?$/;
const IPV4 = {
  test(word: string): boolean {
    const parts = IPV4_SHAPE.exec(word);
    return parts !== null && parts.slice(1, 5).every((part) => Number(part) <= 255);
  },
};

/** A mark standing alone between words: "<" in "Unexpected token < in JSON". */
const MARK_ALONE = /^[<>|&*+/#~^-]{1,3}$/;

/** A sign standing alone between words. */
const SIGN_ALONE = /^(=>|:=|->|=|:)$/;

/** A sign that a value follows, standing at the start of a word. */
const VALUE_SIGN = /^(=>|:=|->|=|:)/;

/**
 * A word that names a secret, at its end. Wide on purpose: "password",
 * "client_secret", "accessToken", "x-api-key", "Authorization", "Cookie",
 * "session_kind", "params". The short ones only as a whole piece ("pw",
 * "user_pin"), since "mapping" and "inside" are ordinary words.
 */
const LABEL_WORD =
  /((pass|pwd|psw|secret|token|key|auth|cookie|credential|cred|session|signature|jwt|otp|bearer|basic|code|csrf|nonce|salt|hmac|private|param|login|user)[A-Za-z0-9_.\-\])]*|(^|[^A-Za-z])(pw|pin|sid|sig|uid|cvv|cvc|ssn|dsn|seed))$/i;

/** The same, with the sign that a value follows glued on: "password:", "token=". */
const LABEL = new RegExp(LABEL_WORD.source.replace(/\$$/, "(=>|:=|->|=|:)"), "i");

/**
 * A scheme named in front of a secret: "Bearer abc". "bearer" in any case
 * and with anything glued in front ("(Bearer", "x-bearer").
 */
const BEARER = /bearer[^A-Za-z0-9]*$/i;

/**
 * "Basic", "Digest", "Negotiate" with anything glued in front. With a
 * capital, or all in capitals, it stops the reading before any word. In
 * small letters ("a basic fault" is ordinary English) only when what
 * follows looks like a value and not a word: it holds a digit, a "+", "/"
 * or "=", or a capital after its first letter.
 */
const SCHEME_NAMED = /(Basic|BASIC|Digest|DIGEST|Negotiate|NEGOTIATE)$/;
const OTHER_SCHEME = /(^|[^A-Za-z0-9])(basic|digest|negotiate)$/i;
const LOOKS_ENCODED = /^(?=.{5,})(?=.*\d|.+[A-Z]|.*[+/=])[A-Za-z0-9+/=_-]+$/;

/** A web or database address with no login, no question mark and no fragment. */
const PLAIN_ADDRESS = /^[a-z][a-z0-9+.-]{0,20}:\/\/[A-Za-z0-9.-]{1,60}(:\d{1,5})?(\/[A-Za-z0-9._/-]{0,60})?[.,;:)]?$/i;

/**
 * A server's name with a port or none ("db.example.com:6543", "localhost"),
 * ending in one of a few common endings, so a key written with dots is not
 * taken for one.
 */
const HOST =
  /^([A-Za-z0-9-]{1,30}\.){1,6}(com|co|net|org|io|dev|app|internal|local)(:\d{1,5})?[.,;:)]?$|^localhost(:\d{1,5})?[.,;:)]?$/i;

/** An "@" in any spelling: plain, full-width, small, percent-coded (once or more), as an entity, "[at]". */
const AT_SIGN = /[@\uFF20\uFE6B]|%(25)*40|&commat;|&#0*64;|&#x0*40;|\[at\]|\(at\)/i;

/** The longest ordinary word kept. Longer than this is a key, not a word. */
const MAX_WORD = 40;

/** From this length on, a word with both a letter and a digit is taken for a key or an id. */
const MIXED_FROM = 16;

/** This many digits in a row: an id, a phone or a card, not a count. */
const MANY_DIGITS = /\d{12}/;

/** Long enough, and mixed enough, to be a key and not a word. */
function keyLike(part: string): boolean {
  return part.length > MAX_WORD || (part.length >= MIXED_FROM && /\d/.test(part) && /[A-Za-z]/.test(part));
}

/** Only the letters and digits of a word, to count digits whatever stands between them. */
function bare(word: string): string {
  return word.replace(/[^A-Za-z0-9]/g, "");
}

/** Ids and tokens that are known by their shape wherever they stand in a word. */
function knownSecretShape(word: string): boolean {
  return (
    /[0-9a-f]{8}[-_][0-9a-f]{4}[-_][0-9a-f]{4}[-_][0-9a-f]{4}[-_][0-9a-f]{12}/i.test(word) ||
    /eyJ[A-Za-z0-9_-]{4}/.test(word) ||
    /sb-[A-Za-z0-9-]{1,80}-auth-token/i.test(word) ||
    /[0-9a-f]{32}/i.test(word)
  );
}

/**
 * Does this word have one of the few shapes that are kept? Everything is
 * refused that is not on this list: any character outside plain English
 * letters, digits and the marks named here (so every kind of quote, every
 * spelling of "@", "=", "$", "%", "\", "&", brackets around letters,
 * invisible characters, letters of other alphabets), and any "name:value" or
 * "name=value" glued together.
 */
function plainShape(word: string): boolean {
  if (CONTRACTION.test(word) || MARK_ALONE.test(word) || SIGN_ALONE.test(word)) return true;
  if (SIZED.test(word)) return true;
  const core = word.replace(AROUND, "");
  return WORDISH.test(core) || NUMBER.test(core);
}

/**
 * A server's name or a plain address is kept only if none of its parts could
 * be an id or a key: the tests here are stricter than for a word, because a
 * dot, a dash or a slash can hide a secret cut in pieces.
 */
function riskyAddress(word: string, after: string | undefined): boolean {
  // "auth.internal: hunter", ".../token: hunter": a ":" that closes the word is a label's sign.
  if (word.endsWith(":") && after !== undefined) return true;
  const digits = word.replace(/\D/g, "");
  if (!IPV4.test(word) && MANY_DIGITS.test(digits)) return true;
  return word
    .split(/[/.:\-_]/)
    .some((part) => part.length > MAX_WORD || (part.length >= 8 && /\d/.test(part) && /[A-Za-z]/.test(part)));
}

/**
 * Must reading stop at this word? `before` and `after` are its neighbours.
 * Every test is on one word of bounded length, so the time taken grows with
 * the length of the message and no faster.
 */
function risky(word: string, before: string | undefined, after: string | undefined): boolean {
  if (AT_SIGN.test(word)) return true;
  const address = HOST.test(word) || PLAIN_ADDRESS.test(word) || IPV4.test(word);
  if (address ? riskyAddress(word, after) : !plainShape(word) || keyLike(word.replace(AROUND, ""))) return true;
  // A label with its sign, in this word or split over two.
  if (!address && LABEL.test(word)) return true;
  if (VALUE_SIGN.test(word) && before !== undefined && LABEL_WORD.test(before.replace(/["]/g, "").replace(AROUND, ""))) return true;
  // "Bearer abc": the word itself goes, since what follows is the secret.
  if (BEARER.test(word) && after !== undefined) return true;
  if (after !== undefined) {
    const core = word.replace(AROUND, "");
    if (SCHEME_NAMED.test(core)) return true;
    if (OTHER_SCHEME.test(core) && LOOKS_ENCODED.test(after.replace(AROUND, ""))) return true;
  }
  if (knownSecretShape(word)) return true;
  // Twelve digits in one word, whatever stands between them ("4111x1111x1111x1111").
  if (!IPV4.test(word) && word.replace(/\D/g, "").length >= 12) return true;
  return false;
}

/**
 * A name a database printed in double quotes (given here without them): kept
 * up to the 63 characters a database allows, unless it looks like a token,
 * a hash, an id or a key rather than a name. A real name is lower-case words
 * joined by "_".
 */
function riskyName(name: string): boolean {
  return (
    knownSecretShape(name) ||
    name.replace(/\D/g, "").length >= 12 ||
    name.split(/[_.]/).some(keyLike) ||
    (name.length >= MIXED_FROM && /\d/.test(name) && /[A-Z]/.test(name)) ||
    (name.length > MAX_WORD && !name.includes("_"))
  );
}

/** How many words past the length limit are still read, to finish a number in groups or reach an "@". */
const READ_AHEAD = 12;

/** How far back from an "@" a login's first half is looked for. */
const WALK_BACK = 10;

/**
 * Keep a text only up to the first word that is not plainly safe; drop the
 * rest and say so with one `[removed]`.
 *
 * The first version was a chain of rules, each taking one kind of secret out
 * of the middle of the text and leaving the rest. Tests on some
 * 14 million inputs (December 2026) kept finding a message where one rule
 * spoiled what another needed: a rule ate a quote and the words inside it
 * stayed; a rule ate the label "password:" and the password stayed; a value
 * with a space kept its second half. The second version read word by word
 * and stopped at the first word on a list of risky kinds, and the tests
 * found spellings the list did not know (a full-width "@", an odd quote,
 * "password(x)", a card number with a comma after it).
 *
 * So the list is the other way round now. The text is read word by word
 * from the start, and a word is KEPT only if it has one of a few plain
 * shapes: English letters and digits in pieces joined by . _ - / ; a
 * number; "don't" and "it's"; a mark standing alone. Reading STOPS at the
 * first word that is anything else. That takes with it, without naming
 * them, every kind of quote, every spelling of "@", "name=value", brackets
 * around letters, invisible characters and other alphabets. A plain-shaped
 * word still stops the reading when it is:
 *
 * - a label with a value to follow ("password:", "token =", "api_key =>",
 *   "Authorization:", "Cookie:"), or "Bearer" or "Basic" before one;
 * - an id of the 8-4-4-4-12 kind, a signed token (`eyJ`), the Supabase
 *   sign-in cookie's name, 32 characters of hex;
 * - long enough to be a key (16 characters with a letter and a digit, or
 *   more than 40 of anything), or 12 digits, in one word or in groups.
 *
 * Nothing after that word is looked at, so nothing after it can leak, and no
 * rule can undo another. What is kept is a run of plain words from the start
 * of the message. The price is the harmless tail of some messages ("Email
 * address [removed]" where it used to end "is invalid"); the error's own
 * code, printed beside the message, still says what kind of fault it was.
 *
 * Three things with other shapes are kept, each under stricter tests of its
 * own. A name a database prints in double quotes right after the word that
 * says what it is (`relation "users"`, `column "timezone"`), since the fault
 * is about that name. A server's name or number address with its port, and
 * a plain address of host and path, since which server failed is the point
 * of such a line. And the few whole messages in `SAFE_WHOLE`.
 *
 * When the stop is at an "@", a word just before it that holds a ":" goes
 * too ("user:pass word@host", a login split by a space in its password).
 *
 * Not caught, and it cannot be: a short plain word with no quote, no label
 * and no "@". Nothing tells such a word from any other.
 *
 * Then it is one line of at most `MAX_MESSAGE` characters.
 */
export function scrub(text: string): string {
  if (typeof text !== "string") return "";
  const folded = head(text)
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  // Something was there, and none of it was read (no gap between words in
  // the first `MAX_READ` characters): say so, never an empty line.
  if (!folded) return text.trim() ? REMOVED : "";
  if (SAFE_WHOLE.has(folded)) return folded;
  const words = folded.split(" ");
  const kept: string[] = [];
  let length = 0;
  let past = 0;
  let stopped = false;
  // A number written in groups ("4111 1111 1111 1111"): how many digits the
  // words just kept hold in a row, and where that run began.
  let digits = 0;
  let digitsFrom = 0;
  for (let i = 0; i < words.length; i++) {
    // Past the length limit a few more words are read, only so that a number
    // in groups or a login that began before the limit is still found whole.
    if (length > MAX_MESSAGE && ++past > READ_AHEAD) break;
    const word = words[i];
    const lettersAndDigits = bare(word);
    if (IPV4.test(word)) digits = 0;
    else if (lettersAndDigits !== "") {
      // The digits this word opens with go on the run ("267x" ends one); a
      // word that is all digits carries it on; the digits a word closes
      // with begin a new one ("card4111").
      const opening = /^\d*/.exec(lettersAndDigits)![0].length;
      const allDigits = opening === lettersAndDigits.length;
      if (opening > 0) {
        if (digits === 0) digitsFrom = kept.length;
        digits += opening;
        if (digits >= 12) {
          kept.length = digitsFrom;
          stopped = true;
          break;
        }
      }
      if (!allDigits) {
        digits = /\d*$/.exec(lettersAndDigits)![0].length;
        digitsFrom = kept.length;
      }
    }
    const name = i > 0 && NAME_WORD.test(words[i - 1]) && QUOTED_NAME.test(word);
    const nameItself = name ? word.replace(/"[.,;:)]?$|^"/g, "") : "";
    const stop = name
      ? riskyName(nameItself) || (word.endsWith(":") && LABEL_WORD.test(nameItself) && i + 1 < words.length)
      : risky(word, words[i - 1], words[i + 1]);
    if (stop) {
      stopped = true;
      // A login may be split by a space in its password ("user:pass word@host"):
      // when the stop is at an "@", the nearest word before it with a ":"
      // inside goes too, and what stood between them.
      if (AT_SIGN.test(word)) {
        for (let back = Math.max(0, kept.length - WALK_BACK); back < kept.length; back++) {
          if (/:./.test(kept[back]) && !IPV4.test(kept[back]) && !NUMBER.test(kept[back].replace(AROUND, ""))) {
            kept.length = back;
            break;
          }
        }
      }
      break;
    }
    kept.push(word);
    length += word.length + 1;
  }
  if (stopped) kept.push(REMOVED);
  const clean = kept.join(" ");
  return clean.length > MAX_MESSAGE ? `${clean.slice(0, MAX_MESSAGE)}…` : clean;
}

/** A name for the line: scrubbed, then letters, digits and a few joiners. */
function tidy(text: string): string {
  return scrub(text).replace(/[^A-Za-z0-9_.$-]/g, "").slice(0, MAX_NAME);
}

/** How the query builder's wrapper starts its message (`drizzle-orm/errors.js`). */
const WRAPPER = "Failed query:";

/** Is this the query builder's wrapper, whose message must never be written? */
function isWrapper(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const message = (error as { message?: unknown }).message;
  return typeof message === "string" && message.trimStart().startsWith(WRAPPER);
}

/** A stand-in for a wrapper with nothing behind it: a name and no message. */
const BARE_WRAPPER = { name: "QueryError", message: "" };

/**
 * The database's own error behind the query builder's wrapper, or the error
 * itself when it is not one. A wrapper inside a wrapper is opened too (a
 * transaction can nest them), a few deep and no further.
 */
function behindWrapper(error: unknown): unknown {
  let real = error;
  for (let depth = 0; depth < 4 && isWrapper(real); depth++) {
    const cause: unknown = (real as { cause?: unknown }).cause;
    real = cause === undefined || cause === null ? BARE_WRAPPER : cause;
  }
  return isWrapper(real) ? BARE_WRAPPER : real;
}

/** The error's name, or the kind of thing that was thrown. */
function nameOf(error: unknown): string {
  const name =
    error && typeof error === "object" && typeof (error as { name?: unknown }).name === "string"
      ? (error as { name: string }).name
      : typeof error;
  return tidy(name) || "Error";
}

/**
 * The error's own code, when it is one short fixed word or a small number
 * ("23505", "ECONNREFUSED", "email_address_invalid", 429): the kind of fault,
 * which stays readable when the message is cut at a quoted value. Anything
 * else (a text with a space or a mark in it, something long enough to be a
 * key or an id, an object) prints no code at all.
 */
function codeOf(error: unknown): string {
  if (!error || typeof error !== "object") return "";
  const code = (error as { code?: unknown }).code;
  if (typeof code === "number") return Number.isInteger(code) && code >= 0 && code < 1_000_000 ? String(code) : "";
  if (typeof code !== "string" || !/^[A-Za-z0-9_]{1,40}$/.test(code)) return "";
  return keyLike(code) || MANY_DIGITS.test(code) || knownSecretShape(code) ? "" : code;
}

/**
 * The error's message, scrubbed. Only `message` is read. A thrown string is
 * its own message; any other thrown value has none, and is never turned into
 * text (it could be a whole answer from a service).
 */
function messageOf(error: unknown): string {
  if (typeof error === "string")
    return error.trimStart().startsWith(WRAPPER) ? "" : scrub(error);
  if (error && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return scrub(message);
  }
  return "";
}

/**
 * The line `logError` writes, as text, so a test can read it.
 *
 * `action` is a fixed word in the code ("recordAttempt", "page.progress").
 * It is cleaned like the name anyway, so a careless caller cannot put a
 * sentence, or a value from a request, into the line through it.
 */
export function errorLine(action: string, error: unknown): string {
  const real = behindWrapper(error);
  const code = codeOf(real);
  return `${LOG_TAG} action=${tidy(action) || "unknown"} name=${nameOf(real)}${code ? ` code=${code}` : ""} message=${messageOf(real)}`;
}

/**
 * Write the line. Never throws: it is called from a `catch`, and a log that
 * failed must not turn a handled error into an unhandled one.
 */
export function logError(action: string, error: unknown): void {
  try {
    console.error(errorLine(action, error));
  } catch {
    // Nothing to do, and nowhere to say so.
  }
}
