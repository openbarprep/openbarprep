import type { Metadata } from "next";
import { Bricolage_Grotesque, Instrument_Sans, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";
import { Analytics } from "@/components/site/Analytics";
import { SiteCourseProvider } from "@/components/public/SiteCourse";
import { firstCourse } from "@/lib/content/course";
import { themeInitScript } from "@/lib/theme";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display-src", axes: ["opsz"] });
const body = Instrument_Sans({ subsets: ["latin"], variable: "--font-body-src", weight: ["400", "500", "600", "700"] });
const mono = IBM_Plex_Mono({ subsets: ["latin"], variable: "--font-mono-src", weight: ["400", "500", "600"] });

/** Same fallback the auth actions and the sitemap already use, so a dev
 * server with nothing set still builds a working URL instead of throwing. */
const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

const title = { default: "Open Bar Prep", template: "%s · Open Bar Prep" };
const description = "The MPRE, Complete. A free MPRE course from Open Bar Prep.";

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title,
  description,
  // Every page under this root writes its own path already (it is the URL
  // the browser is on), so the canonical is just "the URL this page is
  // already served at" rather than a rewrite to some other address.
  alternates: { canonical: "./" },
  // No title or description here (A5 and F1-04 in the October audit): with
  // none of its own, Next gives the share card the page's own title and
  // description, the same words as the tab. A title set here was shared
  // as the bare house name on every page. `url` is "./" for the same reason
  // the canonical is: each page names its own address.
  openGraph: {
    siteName: "Open Bar Prep",
    type: "website",
    url: "./",
    images: ["/opengraph-image.png"],
  },
  twitter: {
    card: "summary_large_image",
  },
};

/* The pre-paint theme script lives in `@/lib/theme`, beside the copy of it
   the 404 and the error page run from React. */

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${display.variable} ${body.variable} ${mono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        {/* Nothing at all unless NEXT_PUBLIC_CF_ANALYTICS_TOKEN is set in the
            build environment, which it is not on any dev server or CI run. */}
        <Analytics />
      </head>
      <body>
        {/* First focusable thing on every page, hidden until a keyboard user
            tabs to it, so a screen reader or keyboard reader is not forced
            through the header and nav on every single page just to reach
            the content. */}
        <a href="#main" className="skip">
          Skip to content
        </a>
        {/* The course the house bar names, held for the error page, which
            cannot read it off the disk itself (see SiteCourse.tsx). */}
        <SiteCourseProvider course={firstCourse()}>{children}</SiteCourseProvider>
      </body>
    </html>
  );
}
