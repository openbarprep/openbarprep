/**
 * The one log line a swallowed error leaves (December audit, BE-15).
 *
 * `logError` is called from every `catch` on the server that used to drop an
 * error without a word. What is under test is the promise in its file: the
 * line holds a fixed tag, the action's name, the error's name and the error's
 * message, and never an email, a password, a token, a cookie, a user id or a
 * request body.
 *
 * The secrets below are made up for this file and open nothing.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { DrizzleQueryError } from "drizzle-orm/errors";
import { LOG_TAG, errorLine, logError, scrub } from "@/lib/log";

const EMAIL = "reader.name+mpre@example.co.uk";
const USER_ID = "8a3e2f4c-1b2d-4e5f-9a6b-7c8d9e0f1a2b";
const PASSWORD = "correct-horse-battery";
// Three dotted parts starting `eyJ`: the shape of a sign-in token.
const TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJub2JvZHkifQ.c2lnbmF0dXJlLW5vdC1yZWFs";
const DATABASE = `postgresql://obr_app.projectref:${PASSWORD}@pooler.example.com:5432/postgres`;
const COOKIE = "sb-projectref-auth-token=base64-eyJub3QiOiJyZWFsIn0";
const ONE_TIME_CODE = "pkce_3f9a1c0e5b7d2a4c6e8f0a1b3c5d7e9f1a2b3c4d5e6f7a8b9c0d";

afterEach(() => vi.restoreAllMocks());

describe("the line", () => {
  it("is the tag, the action, the error's name and its message, on one line", () => {
    const error = Object.assign(new Error("canceling statement due to statement timeout"), {
      name: "PostgresError",
    });
    expect(errorLine("recordAttempt", error)).toBe(
      `${LOG_TAG} action=recordAttempt name=PostgresError message=canceling statement due to statement timeout`,
    );
  });

  it("keeps the name of the table or column a database error is about", () => {
    expect(scrub('relation "app.sessions" does not exist')).toBe(
      'relation "app.sessions" does not exist',
    );
    expect(scrub('duplicate key value violates unique constraint "question_attempts_session_question"')).toBe(
      'duplicate key value violates unique constraint "question_attempts_session_question"',
    );
  });

  it("folds a message of several lines into one, and cuts a long one short", () => {
    expect(scrub("first line\n  second line\r\nthird")).toBe("first line second line third");
    const long = scrub("word ".repeat(200));
    expect(long.length).toBeLessThanOrEqual(201);
    expect(long.endsWith("…")).toBe(true);
    expect(errorLine("x", new Error("a\nb"))).not.toContain("\n");
  });
});

describe("what the wider patterns leave alone", () => {
  it("a time, a table and a column, with no @ after them", () => {
    expect(errorLine("action", new Error("timeout at 10:30 on relation app.sessions"))).toBe(
      "[obr-error] action=action name=Error message=timeout at 10:30 on relation app.sessions",
    );
  });
});

describe("what never reaches the line", () => {
  const strips = (message: string, secret: string) => {
    const line = errorLine("action", new Error(message));
    expect(line).not.toContain(secret);
    return line;
  };

  it("an email address", () => {
    strips(`Email address "${EMAIL}" is invalid`, EMAIL);
    strips(`no user ${EMAIL} here`, EMAIL);
    strips(`no user ${EMAIL} here`, "example.co.uk");
    // Letters of any language, unquoted.
    strips("bad josé@exämple.com here", "josé");
    strips("bad josé@exämple.com here", "exämple");
  });

  it("a password, wherever it sits", () => {
    strips(`could not connect to ${DATABASE}`, PASSWORD);
    // The user name inside a database address goes with the password.
    strips(`could not connect to ${DATABASE}`, "obr_app.projectref");
    strips(`sign-in refused: password=${PASSWORD} for the account`, PASSWORD);
    strips(`bad body {"password":"${PASSWORD}"}`, PASSWORD);
    strips(`password: '${PASSWORD}'`, PASSWORD);
    // A login in an address with no "scheme://" in front.
    strips(`could not connect to obr_app:${PASSWORD}@db.example.com:5432`, PASSWORD);
    strips(`could not connect to obr_app:${PASSWORD}@db.example.com:5432`, "obr_app");
    // A secret with an "@" in it is removed whole, labelled or not.
    strips("refused password:P@ssw0rd! for the account", "ssw0rd");
    strips("refused password=ab:cd@Tail9! for the account", "Tail9");
    strips("refused obr_app:P@ss@w0rd!@db.example.com now", "w0rd");
    // Nothing after the login loses the rule meant for it.
    strips("refused db:pw@host,password: hunter2 here", "hunter2");
    strips("refused a:b@h,Bearer tok123 here", "tok123");
    strips('refused email:bob@example.com,"name":"Jane Doe" here', "Doe");
    strips('refused email:bob@example.com,"name":"Jane Doe" here', "bob");
    // The third review's cases.
    strips("could not connect to obr_app:Secr3t!x@db.example.com", "Secr3t");
    strips('bad "email":bob@example.com here', "bob");
    strips("bad :bob@example.com here", "bob");
    strips("refused u:P@a;b,c&d@db.example.com now", "a;b,c&d");
    strips('refused u:P"@ss@db.example.com now', 'P"');
    // The fourth review: an address at the start of a longer quote.
    strips('invalid input syntax for type integer: "bob@example.com my secret note"', "my secret note");
    strips("invalid input syntax for type integer: 'bob@example.com my secret note'", "my secret note");
    strips("invalid input syntax for type integer: `bob@example.com my secret note`", "my secret note");
    // The fifth review: a quoted value that holds its own quote.
    strips('invalid input syntax: "bob@example.com" my secret note"', "my secret note");
    strips("invalid input syntax: 'bob@example.com' my secret note'", "my secret note");
    strips("invalid input syntax: `bob@example.com` my secret note`", "my secret note");
    // The sixth review: a later rule must never eat a closing quote. Quoted
    // text is cut first, so there is none left for it to eat.
    strips('bad value: "bob@example.com" my secret note password=x"', "my secret note");
    strips('bad value: "my secret note token: abc"', "my secret note");
    strips('refused password=abc"def ghi"jkl here', "ghi");
    strips('refused password=abc"def ghi"jkl here', "jkl");
    strips("bad value: 'my secret note code=abc'", "my secret note");
    // A quote left open by the read limit takes the rest of the message.
    strips(`bad value: "my secret note ${"x ".repeat(6000)}`, "my secret note");
  });

  it("a token", () => {
    strips(`jwt ${TOKEN} expired`, TOKEN);
    strips(`jwt ${TOKEN} expired`, "eyJ");
    strips(`Authorization: Bearer ${TOKEN}`, TOKEN);
    strips(`link /auth/confirm?token_hash=${ONE_TIME_CODE}&type=email failed`, ONE_TIME_CODE);
    strips(`code=${ONE_TIME_CODE}`, ONE_TIME_CODE);
    strips(`flow ${ONE_TIME_CODE} not found`, ONE_TIME_CODE);
    strips("hash 3f9a1c0e5b7d2a4c6e8f0a1b3c5d7e9f was refused", "3f9a1c0e5b7d2a4c6e8f0a1b3c5d7e9f");
  });

  it("a cookie", () => {
    strips(`request carried ${COOKIE}`, COOKIE);
    strips(`request carried ${COOKIE}`, "base64-");
    strips("cookie: obr-theme=dark; other=1", "obr-theme=dark");
  });

  it("a user id", () => {
    strips(`insert or update on user ${USER_ID} failed`, USER_ID);
    strips(`Key (user_id)=(${USER_ID.toUpperCase()}) is not present`, USER_ID.toUpperCase());
  });

  it("what a reader typed, when the database quotes it back", () => {
    // The one way a request's own words get into a database message.
    const line = strips('invalid input syntax for type integer: "my secret note"', "my secret note");
    expect(line).toContain("invalid input syntax for type integer");
    strips("value 'hello there' is out of range", "hello there");
    // A quoted word that is not the name of a table or a column goes too.
    strips('invalid input value for enum mode: "anything"', "anything");
    // Quotes inside the quoted text do not leave its middle standing...
    strips('invalid input syntax for type integer: "he said "keep this quiet" to me"', "keep this quiet");
    strips("bad value 'it said 'keep this quiet' twice'", "keep this quiet");
    strips("bad value `keep this quiet`", "keep this quiet");
    // ...and a quote that never closes takes the rest with it.
    strips('invalid input syntax for type json: "keep this quiet', "keep this quiet");
    // An apostrophe is not a quote: the sentence around it stays whole.
    expect(scrub("the worker's code had hung and it can't answer")).toBe(
      "the worker's code had hung and it can't answer",
    );
  });

  it("a request body, and anything else the error carries beside its message", () => {
    // What a database error can carry: the query, its parameters, the detail
    // line (which quotes the row), and a cause. None of them is ever read.
    const error = Object.assign(new Error("insert failed"), {
      name: "PostgresError",
      detail: `Key (user_id)=(${USER_ID}) already exists.`,
      query: "insert into app.profiles (display_name) values ($1)",
      parameters: [EMAIL, PASSWORD],
      body: { email: EMAIL, password: PASSWORD },
      cause: new Error(`cause names ${EMAIL}`),
      stack: `Error: insert failed\n    at ${EMAIL}`,
    });
    const line = errorLine("setDisplayName", error);
    expect(line).toBe(`${LOG_TAG} action=setDisplayName name=PostgresError message=insert failed`);
  });

  it("the question and its values, which the query builder puts in its own error", () => {
    // What every database error really looks like on the site: drizzle wraps
    // it, and the wrapper's message is the SQL and every value sent with it.
    const cause = Object.assign(new Error("canceling statement due to statement timeout"), {
      name: "PostgresError",
    });
    const wrapped = new DrizzleQueryError(
      'update "app"."profiles" set "display_name" = $1 where "app"."profiles"."user_id" = $2',
      ["Maya Ortiz", USER_ID],
      cause,
    );
    expect(wrapped.message).toContain("Maya Ortiz");
    const line = errorLine("setDisplayName", wrapped);
    // The line is about the database's own error, behind the wrapper.
    expect(line).toBe(
      `${LOG_TAG} action=setDisplayName name=PostgresError message=canceling statement due to statement timeout`,
    );
    for (const secret of ["Maya", "Ortiz", USER_ID, "Failed query", "update", "display_name", "params"])
      expect(line).not.toContain(secret);
  });

  it("the same, wrapped twice, and with nothing behind the wrapper", () => {
    const inner = new DrizzleQueryError("select 1", ["Maya Ortiz"], new Error("connection refused"));
    const outer = new DrizzleQueryError("select 2", ["secret value"], inner);
    expect(errorLine("action", outer)).toBe(`${LOG_TAG} action=action name=Error message=connection refused`);

    const bare = new DrizzleQueryError("select 1", ["Maya Ortiz"]);
    expect(errorLine("action", bare)).toBe(`${LOG_TAG} action=action name=QueryError message=`);
    // The wrapper's text thrown as a plain string is not written either.
    expect(errorLine("action", bare.message)).toBe(`${LOG_TAG} action=action name=string message=`);
    // Wrapped deeper than is ever opened: nothing of it is written.
    let deep: Error = new Error("the real reason");
    for (let i = 0; i < 10; i++) deep = new DrizzleQueryError("select 1", ["Maya Ortiz"], deep);
    expect(errorLine("action", deep)).toBe(`${LOG_TAG} action=action name=QueryError message=`);
  });

  it("a thrown value that is not an error is never turned into text", () => {
    const thrown = { email: EMAIL, password: PASSWORD, token: TOKEN };
    expect(errorLine("action", thrown)).toBe(`${LOG_TAG} action=action name=object message=`);
    expect(errorLine("action", null)).toBe(`${LOG_TAG} action=action name=object message=`);
    expect(errorLine("action", undefined)).toBe(`${LOG_TAG} action=action name=undefined message=`);
    // A thrown string is its own message, scrubbed like any other.
    expect(errorLine("action", `no user ${EMAIL}`)).not.toContain(EMAIL);
  });

  it("everything at once, in a name and an action as well", () => {
    const everything = `${EMAIL} ${USER_ID} ${TOKEN} ${DATABASE} ${COOKIE} password=${PASSWORD}`;
    const error = Object.assign(new Error(everything), { name: `Bad ${EMAIL}` });
    const line = errorLine(`save ${EMAIL} ${USER_ID}`, error);
    for (const secret of [EMAIL, "reader.name", USER_ID, TOKEN, "eyJ", PASSWORD, COOKIE, "obr_app"])
      expect(line).not.toContain(secret);
    expect(line.startsWith(`${LOG_TAG} action=`)).toBe(true);
  });
});

describe("logError", () => {
  it("writes the line to the error log, once", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logError("page.progress", new Error(`could not read rows for ${USER_ID}`));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]).toEqual([
      `${LOG_TAG} action=page.progress name=Error message=could not read rows for [removed]`,
    ]);
  });

  it("never throws, whatever it is handed and whatever the log does", () => {
    vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("the log is broken");
    });
    const hostile = {
      get name(): string {
        throw new Error("no name");
      },
    };
    expect(() => logError("action", hostile)).not.toThrow();
    expect(() => logError("action", new Error("fine"))).not.toThrow();
  });
});

/**
 * The cleaner keeps a message only up to the first word that could name a
 * reader or open a door (24 Dec 2026). Every case below was a way round the
 * earlier chain of rules, and was proved by running it.
 */
describe("reading stops at the first risky word", () => {
  const SECRET = "SEKRIT9word";
  const gone = (message: string, ...secrets: string[]) => {
    const out = scrub(message);
    for (const s of [SECRET, ...secrets]) expect(out, message).not.toContain(s);
    return out;
  };

  it("a labelled value with a space in it, and a label after a label", () => {
    gone(`refused Authorization: Basic dXNlcg== ${SECRET}`, "dXNlcg");
    gone(`refused Cookie: a=1; sb=${SECRET}`);
    gone(`refused token: abc ${SECRET}`, "abc");
    gone(`refused bearer token: ${SECRET}`);
    gone(`refused password = ${SECRET}`);
    gone(`refused password => ${SECRET}`);
    gone(`refused (Bearer ${SECRET})`);
    gone(`refused x-bearer ${SECRET}`);
  });

  it("labels the old list did not know", () => {
    for (const label of ["client_secret=", "accessToken:", "secret_key=", "id_token=", "apikey:", "API key:", "x-api-key:", "session_id=", "csrf="])
      gone(`refused ${label}${SECRET} here`);
  });

  it("quotes of two kinds, an odd number of quotes, and a quote after a letter", () => {
    gone(`bad 'a "b' ${SECRET} "c' end`);
    gone(`bad "a" b "${SECRET} c`);
    gone(`bad user'${SECRET} smith' end`);
    gone(`bad \u201C${SECRET} note\u201D end`);
    gone(`bad \u00AB${SECRET} note\u00BB end`);
    gone(`bad relation "users" "${SECRET}" end`);
    gone(`bad column "a" ${SECRET}" end`, "end");
  });

  it("a quote left open by the read limit, with a quote inside it", () => {
    gone(`bad value: "one" ${SECRET} ${"x ".repeat(6000)}"`);
  });

  it("a login in pieces", () => {
    gone(`could not connect to postgres://obr_app:Pa"${SECRET}@db.example.com/x`, "obr_app", "Pa");
    gone(`could not connect to postgres://obr_app:${SECRET} pw@db.example.com/x`, "obr_app");
    gone(`could not connect to obr_app:${SECRET} pw@db.example.com`, "obr_app");
    gone(`mail to bob%40example.com failed ${SECRET}`, "bob");
  });

  it("ids and keys next to other letters, and keys in pieces", () => {
    gone(`row user_6f1c2a9e-3b7d-4e21-9a55-0c8d7e1f2b34 ${SECRET}`, "6f1c2a9e");
    gone(`row x6f1c2a9e-3b7d-4e21-9a55-0c8d7e1f2b34y ${SECRET}`, "3b7d");
    gone(`key abc123def456.ghi789jkl012.mno345 ${SECRET}`, "ghi789");
    gone(`key zz_fake_Ab12Cd34Ef56Gh78 ${SECRET}`, "Ab12");
    gone(`token x_eyJhbGciOi.eyJzdWIi.sig.more.parts ${SECRET}`, "eyJzdWIi", "parts");
    gone(`card 4111 1111 1111 1111 x`, "1111 1111");
    gone(`card 4111111111111111 ${SECRET}`, "4111");
  });

  it("says [removed], never nothing, for a message with no gap between words", () => {
    expect(scrub("z".repeat(12_000))).toBe("[removed]");
    expect(scrub("")).toBe("");
    expect(scrub("   ")).toBe("");
  });

  it("takes no longer on one long word than on many short ones", () => {
    const started = performance.now();
    for (const text of ["z".repeat(10_000) + " x", '"' + "@".repeat(9_998) + " x", "z:".repeat(4_999) + " x"])
      scrub(text);
    expect(performance.now() - started).toBeLessThan(100);
  });

  it("keeps what a line is for: the plain words, a database's names, a server's name", () => {
    const same = [
      "canceling statement due to statement timeout",
      'duplicate key value violates unique constraint "question_attempts_user_id_question_id_key"',
      'null value in column "timezone" of relation "profiles" violates not-null constraint',
      'insert or update on table "sessions" violates foreign key constraint "sessions_user_id_fkey"',
      "permission denied for schema auth",
      "connect ECONNREFUSED 127.0.0.1:5432",
      "getaddrinfo ENOTFOUND aws-0-us-east-1.pooler.supabase.com",
      "request to https://challenges.cloudflare.com/turnstile/v0/siteverify failed",
      "For security purposes, you can only request this after 37 seconds.",
      "New password should be different from the old password.",
      "Invalid Refresh Token: Refresh Token Not Found",
      "it's broken and don't retry",
    ];
    for (const message of same) expect(scrub(message)).toBe(message);
    expect(scrub('invalid input syntax for type uuid: "abc def"')).toBe("invalid input syntax for type uuid: [removed]");
    expect(scrub('password authentication failed for user "obr_app"')).toBe(
      "password authentication failed for user [removed]",
    );
    expect(scrub('Email address "typo@example.com" is invalid')).toBe("Email address [removed]");
    expect(scrub("Cannot read properties of undefined (reading 'id')")).toBe(
      "Cannot read properties of undefined (reading [removed]",
    );
  });

  it("a kept name must look like a name", () => {
    gone(`relation "eyJhbGciOiJIUzI1NiJ9" ${SECRET}`, "eyJhbGci");
    gone(`relation "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6" ${SECRET}`, "a1b2c3d4");
  });
});

/**
 * Round two (24 Dec 2026): a word is kept only if it has a plainly safe
 * shape. Each case here got past the list of risky kinds that came before,
 * proved by helpers that ran the real code (about 4.3 million inputs).
 */
describe("a word is kept only if it is plainly safe", () => {
  const SECRET = "hunter";
  const gone = (message: string, ...secrets: string[]) => {
    const out = scrub(message);
    for (const s of secrets.length ? secrets : [SECRET]) expect(out, message).not.toContain(s);
    return out;
  };

  it("a word shaped like an address or a server still goes through every other test", () => {
    gone("GET https://api.example.com/v1/customers/447911123456 failed", "447911123456");
    gone("GET https://x.co/4111111111111111 failed", "4111");
    gone("GET https://x.co/4111/1111/1111/1111 failed", "1111/1111");
    gone("host 447911123456.example.com:443 down", "447911123456");
    gone("GET https://x.co/eyJhbGciOiJ.eyJzdWIiOiJ.abcDEF failed", "eyJzdWIi");
    gone("GET https://x.co/sb-abcdefghijklmnopqrst-auth-token failed", "abcdefghij");
    gone("GET https://x.co/a1b2c3d4e5f6g7h.i8j9k0l1m2n3o4p failed", "a1b2c3d4");
    gone("GET https://x.co/12345678-1234-1234-1234-123456789012 failed", "123456789012");
    gone("POST https://x.co/auth/token: hunter");
    gone("auth.internal: hunter");
    gone("GET https://x.co/Bearer hunter");
  });

  it("a card or phone number, whatever touches its groups or joins them", () => {
    gone("card 3782 822463 10005, declined", "822463", "10005");
    gone("call +44 7911 123456, thanks", "7911", "123456");
    gone("card #4111 1111 1111 1111, declined", "4111", "1111");
    gone("[4111 1111 1111 1111]", "4111", "1111");
    gone("number=4111 1111 1111 1111;", "4111", "1111");
    for (const join of ["/", "_", ",", ":", "\u2013", "\u2011", " - "])
      gone(`card 4111${join}1111${join}1111${join}1111 x`, "1111");
    gone("id 123456,789012 x", "123456", "789012");
    // A number address is not a card: it is kept, with a count beside it.
    expect(scrub("connect ECONNREFUSED 192.168.100.200:5432 after 3 tries")).toBe(
      "connect ECONNREFUSED 192.168.100.200:5432 after 3 tries",
    );
  });

  it("a kept database name must be a name, and a label in one still hides nothing", () => {
    gone('column "zz_fake_4eC39HqLyjWDarj" does not exist', "4eC39");
    gone('type "abc123def456ghi7"', "abc123");
    gone('relation "a123e4567_e89b_12d3_a456_4266141740"', "e89b");
    gone('column "a.eyJhbGciOiJIUzI1NiJ9"', "eyJhbGci");
    gone('type "ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFG"', "ABCDEFGH");
    gone('column "password": hunter');
    gone('column "password" = hunter');
  });

  it("the length limit does not end the reading in the middle of a login or a number", () => {
    gone("a ".repeat(95) + "bob:hunter two@db.example.com", "bob", "hunter");
    gone("a ".repeat(96) + "4111 1111 1111 1111", "4111");
    gone("bob:hunter" + " ".repeat(9995) + "two@db.example.com", "bob", "hunter");
    gone("bob:my very long secret pass@db.example.com", "bob", "secret");
    gone("postgres://bob:123 456@db.example.com/app", "bob", "123");
  });

  it("labels: short ones, other signs, marks between label and value", () => {
    for (const label of ["pw", "pin", "sid", "sig", "hmac", "pswd", "cred", "private", "user_pin", "senha", "\u043f\u0430\u0440\u043e\u043b\u044c"])
      gone(`refused ${label}=hunter here`);
    for (const label of ["pw:", "pin:", "sid:", "sig:", "private:", "login:", "user:"]) gone(`refused ${label} hunter here`);
    gone("host=db.example.com port=5432 dbname=app user=bobsmith password=hunter2", "bobsmith", "hunter2");
    for (const form of [
      "password(hunter)", "password[hunter]", "password->hunter", "password -> hunter", "{password} = hunter",
      "password[0] = hunter", "token[0]=hunter", "password\uFF1Dhunter", "password\uFF1Ahunter",
      "pass\uFE0Fword=hunter", "pass\u00ADword=hunter", "pwd%3Dhunter",
    ])
      gone(`refused ${form} here`);
  });

  it("Bearer and Basic in every joining and case", () => {
    for (const form of ["basic dXNlcjpwYXNz", "BASIC dXNlcjpwYXNz", "Basic dXNlcjpwYXNz"]) gone(`refused ${form}`, "dXNlcjpw");
    for (const form of ["Bearer,abcdef", "Bearer(abcdef)", "Bearer+abcdef", "Bearer%20abcdef"]) gone(`refused ${form}`, "abcdef");
    // "basic" before an ordinary word is ordinary English.
    expect(scrub("a basic fault in the reader")).toBe("a basic fault in the reader");
  });

  it("quotes that are not quotes on a keyboard, and quotes written as codes", () => {
    for (const [open, close] of [
      ["\u00B4", "\u00B4"], ["\u2032", "\u2032"], ["\u02BC", "\u02BC"], ["\uFF02", "\uFF02"], ["\u300C", "\u300D"],
      ["&quot;", "&quot;"], ["&apos;", "&apos;"], ["%22", "%22"], ["\\x22", "\\x22"], ["\\u0022", "\\u0022"],
    ])
      gone(`value ${open}hunter${close} bad`);
    gone("Key (username)=(bobsmith) already exists.", "bobsmith");
    gone("Key (display_name)=(Bob Smith) already exists.", "Bob", "Smith");
  });

  it("an '@' in other spellings, and invisible characters inside a secret", () => {
    for (const at of ["\uFF20", "\uFE6B", "[at]", "&commat;", "%2540", "%40"]) gone(`mail bob${at}example.com failed`, "bob", "example");
    gone("login bob:hunter\uFF20db.example.com failed", "bob", "hunter");
    gone("id 123e4567\u200B-e89b-12d3\u200B-a456-4266\u200B14174000 x", "e89b", "a456");
    gone("key zz_fake_4eC39\u00ADHqLyjWDarjtT1\u00ADzdp7dc x", "HqLyjW", "zdp7dc");
    gone("token eyJ\u200BhbGciOiJ x", "hbGciOiJ");
  });

  it("the query builder's text is never a line, wherever it starts in a message", () => {
    for (const lead of ["Error: ", "save failed: ", ""]) {
      const line = errorLine(
        "recordAttempt",
        Object.assign(new Error(`${lead}Failed query: select name from users where id = $1\nparams: hunter`), { name: "Error" }),
      );
      expect(line).not.toContain("hunter");
      expect(line).not.toContain("params");
    }
  });

  it("prints the error's own code when it is one short fixed word, and nothing else as a code", () => {
    const withCode = (code: unknown) => errorLine("act", Object.assign(new Error("no"), { code }));
    expect(withCode("23505")).toBe("[obr-error] action=act name=Error code=23505 message=no");
    expect(withCode("ECONNREFUSED")).toBe("[obr-error] action=act name=Error code=ECONNREFUSED message=no");
    expect(withCode("email_address_not_authorized")).toBe(
      "[obr-error] action=act name=Error code=email_address_not_authorized message=no",
    );
    expect(withCode(429)).toBe("[obr-error] action=act name=Error code=429 message=no");
    for (const hostile of [
      "bob@example.com", "6f1c2a9e-3b7d-4e21-9a55-0c8d7e1f2b34", "password=hunter2-Zq7", "zz_fake_4eC39HqLyjWDarjtT1zdp7dc",
      "eyJhbGciOiJIUzI1NiJ9", "4111111111111111", "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6", { a: 1 }, "two\nlines",
      "a".repeat(41), "two words", 1.5, -1, 4111111111111111, null, undefined, "",
    ])
      expect(withCode(hostile), String(hostile)).toBe("[obr-error] action=act name=Error message=no");
  });

  it("keeps the real lines whole that a list of risky words used to cut", () => {
    for (const message of [
      "value too long for type character varying(64)",
      "write CONNECT_TIMEOUT aws-0-ap-southeast-1.pooler.supabase.com:6543",
      "connect ETIMEDOUT 151.101.193.140:443",
      "app.delete_auth_user: delete the app.profiles row first",
      "MaxClientsInSessionMode: max clients reached - in Session mode max clients are limited to pool_size",
      "This endpoint requires a Bearer token",
      "Unexpected token < in JSON at position 0",
    ])
      expect(scrub(message)).toBe(message);
    // The Hyperdrive host's first part is an id, and goes.
    expect(scrub("write CONNECT_TIMEOUT eb0abac93d9e4c7187764896ba899d78.hyperdrive.local:5432")).toBe(
      "write CONNECT_TIMEOUT [removed]",
    );
  });
});

