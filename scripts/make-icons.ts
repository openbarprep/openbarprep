/**
 * The site's icons and its link preview, drawn from the one mark.
 *
 * The mark is `src/app/icon.svg`: a ring, drawn as a shape, in a black square.
 * It used to be a letter O in whatever font the device had, so it changed from
 * one device to the next (December audit, report 07, item 11). This file turns
 * that one drawing into the pictures browsers ask for: `icon.png` (512),
 * `apple-icon.png` (180) and `favicon.ico` (16, 32 and 48). Next.js finds them
 * by name; nothing imports this file.
 *
 * It also draws `opengraph-image.png`, the 1200 by 630 card a chat app or
 * Reddit shows for a shared link (item 1 of the same report; the owner's pick,
 * card 1), and the line of words that stands in for it. The three numbers are
 * the course's own (`courseCounts`), and the type is the site's own, taken
 * from the last build: the browser gets the fonts exactly as the pages do.
 *
 * Run by hand when the mark, the card or the counts change (a test says when
 * the counts have), and commit what it writes:
 *
 *   npm run build && npx tsx scripts/make-icons.ts
 *
 * It draws with the test browser the site already has (Playwright's Chromium),
 * and reaches nothing outside this machine.
 */

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { chromium, type Browser } from "@playwright/test";
import { listCourses } from "../src/lib/content/course";
import { courseCounts } from "../src/lib/content/facts";

const APP = join(import.meta.dirname, "..", "src", "app");
const MARK = readFileSync(join(APP, "icon.svg"), "utf8");

function save(name: string, bytes: Buffer): void {
  writeFileSync(join(APP, name), bytes);
  console.log(`wrote src/app/${name} (${(bytes.length / 1024).toFixed(1)} KB)`);
}

/** One block of a PNG file: length, name, data, checksum. */
function chunk(name: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(name, "latin1"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/**
 * A square of pixels as a PNG that keeps its see-through channel. A browser's
 * own screenshot drops that channel from a solid picture, and Next's build
 * refuses an `.ico` whose PNGs lack it ("The PNG is not in RGBA format!").
 */
function png(size: number, rgba: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.writeUInt8(8, 8); // bits a channel
  ihdr.writeUInt8(6, 9); // red, green, blue, see-through
  // Each line opens with one byte naming its filter; 0 is none.
  const lines = Buffer.concat(
    Array.from({ length: size }, (_, y) =>
      Buffer.concat([Buffer.from([0]), rgba.subarray(y * size * 4, (y + 1) * size * 4)]),
    ),
  );
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(lines, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** The mark at one size, drawn at that size rather than shrunk from a big one. */
async function mark(browser: Browser, size: number): Promise<Buffer> {
  const page = await browser.newPage();
  const pixels = await page.evaluate(
    async ({ svg, size }) => {
      const img = new Image();
      img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const pen = canvas.getContext("2d")!;
      pen.drawImage(img, 0, 0, size, size);
      return Array.from(pen.getImageData(0, 0, size, size).data);
    },
    { svg: MARK, size },
  );
  await page.close();
  return png(size, Buffer.from(pixels));
}

/** An `.ico` is a short list of sizes, then the PNGs themselves. */
function ico(images: { size: number; file: Buffer }[]): Buffer {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2); // an icon, not a cursor
  head.writeUInt16LE(images.length, 4);
  let at = head.length;
  images.forEach(({ size, file }, i) => {
    const row = 6 + 16 * i;
    head.writeUInt8(size, row);
    head.writeUInt8(size, row + 1);
    head.writeUInt16LE(1, row + 4);
    head.writeUInt16LE(32, row + 6);
    head.writeUInt32LE(file.length, row + 8);
    head.writeUInt32LE(at, row + 12);
    at += file.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.file)]);
}

/** The site's `@font-face` rules out of the last build, fonts and all. */
function siteFonts(): string {
  const dir = join(import.meta.dirname, "..", ".next-build", "static", "chunks");
  let sheets: string[];
  try {
    sheets = readdirSync(dir).filter((f) => f.endsWith(".css"));
  } catch {
    throw new Error("No .next-build: run `npm run build` first. The card uses its fonts.");
  }
  const faces = sheets.flatMap(
    (f) => readFileSync(join(dir, f), "utf8").match(/@font-face\s*\{[^}]*\}/g) ?? [],
  );
  return faces
    .filter((face) => /woff2/.test(face))
    .map((face) =>
      face.replace(/url\(["']?([^"')]+)["']?\)/, (_, url: string) => {
        const font = readFileSync(join(dir, url)).toString("base64");
        return `url(data:font/woff2;base64,${font})`;
      }),
    )
    .join("\n");
}

const CARD_CSS = `
* { box-sizing: border-box; margin: 0; padding: 0; }
body { width: 1200px; height: 630px; overflow: hidden; position: relative; padding: 64px 72px 0;
  background: #fff; color: #111; font-family: "Instrument Sans"; font-variant-ligatures: none;
  -webkit-font-smoothing: antialiased; }
.top { display: flex; align-items: center; gap: 18px; }
.top svg { display: block; width: 60px; height: 60px; }
.name { font: 800 32px "Bricolage Grotesque"; letter-spacing: -.02em; }
.url { margin-left: auto; font: 400 21px "IBM Plex Mono"; letter-spacing: .12em; text-transform: uppercase; color: #4d4d4d; }
h1 { font: 800 128px/.96 "Bricolage Grotesque"; letter-spacing: -.042em; margin: 54px 0 0 -5px; white-space: nowrap; }
.free { display: flex; align-items: center; gap: 22px; margin-top: 34px; font-size: 50px; font-weight: 600; letter-spacing: -.015em; }
.free i { width: 10px; height: 52px; background: #c2841a; }
.foot { position: absolute; left: 72px; right: 72px; bottom: 56px; border-top: 3px solid #111; padding-top: 22px;
  display: flex; justify-content: space-between; }
.n { display: flex; align-items: baseline; gap: 16px; }
.n b { font: 800 66px/1 "Bricolage Grotesque"; letter-spacing: -.025em; }
.n span { font: 400 24px "IBM Plex Mono"; letter-spacing: .1em; text-transform: uppercase; color: #4d4d4d; }
`;

/** The link preview, and the words read out in its place. */
async function card(browser: Browser): Promise<{ picture: Buffer; words: string }> {
  const { chapters, questions, exams } = courseCounts(listCourses()[0]);
  const facts: [number, string][] = [
    [chapters, "chapters"],
    [questions, "practice questions"],
    [exams, "timed exams"],
  ];
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(`<style>${siteFonts()}${CARD_CSS}</style>
    <div class="top">${MARK}<span class="name">Open Bar Prep</span><span class="url">openbarprep.com</span></div>
    <h1>Free MPRE course</h1>
    <p class="free"><i></i>No account to start. Nothing to buy.</p>
    <div class="foot">${facts.map(([n, what]) => `<p class="n"><b>${n}</b><span>${what}</span></p>`).join("")}</div>`);
  await page.evaluate(() => document.fonts.ready);
  const missing = await page.evaluate(() =>
    ["Bricolage Grotesque", "Instrument Sans", "IBM Plex Mono"].filter(
      (f) => ![...document.fonts].some((face) => face.family.replace(/"/g, "") === f && face.status === "loaded"),
    ),
  );
  if (missing.length) throw new Error(`The build has no font named ${missing.join(", ")}.`);
  const picture = await page.screenshot();
  await page.close();
  const counted = facts.map(([n, what]) => `${n} ${what}`).join(", ");
  return {
    picture,
    words: `Open Bar Prep: free MPRE course. No account to start. Nothing to buy. ${counted}.`,
  };
}

async function main(): Promise<void> {
  // Smooth, evenly spaced letters, the same on any machine that runs this.
  const browser = await chromium.launch({
    args: ["--font-render-hinting=none", "--disable-lcd-text"],
  });
  try {
    save("icon.png", await mark(browser, 512));
    save("apple-icon.png", await mark(browser, 180));
    const sizes = [16, 32, 48];
    const small = [];
    for (const size of sizes) small.push({ size, file: await mark(browser, size) });
    save("favicon.ico", ico(small));
    const { picture, words } = await card(browser);
    save("opengraph-image.png", picture);
    save("opengraph-image.alt.txt", Buffer.from(`${words}\n`));
  } finally {
    await browser.close();
  }
}

void main();
