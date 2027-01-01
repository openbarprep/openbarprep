import { cache } from "react";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db";
import {
  drizzleRepo,
  EMPTY_PROFILE,
  type Profile,
  type StudyRepo,
} from "@/lib/study/repo";
import { getEnrollment } from "@/lib/study/enrollment";
import { todayIn } from "@/lib/dates";
import { currentUser, hasSupabaseSession } from "@/lib/supabase/server";
import type { Enrollment } from "@/lib/study/repo";
import { logError } from "@/lib/log";

/** What the two form screens ask for: the row, and whether it was read. */
export type EnrollmentRead = {
  enrollment: Enrollment | null;
  /** False when the read failed. `enrollment` says nothing at all then. */
  known: boolean;
};

/**
 * One plan read, with a failure turned into `known: false`.
 *
 * That flag is the whole point of this file. Today sends a reader with no
 * plan to Start, and "no plan" and "we could not read your plan this second"
 * are the same `null` from one query — send the second one to Start and a
 * reader with a plan is bounced out of their own day by a blip. Every caller
 * is expected to do nothing rather than guess.
 *
 * Injected rather than reaching for `getDb()` itself, so the flag is testable
 * over an array and over a repository that throws, with no database and no
 * session anywhere near it.
 */
export async function planRead(
  repo: StudyRepo,
  userId: string,
  course: string,
): Promise<EnrollmentRead> {
  try {
    return { enrollment: await getEnrollment(repo, userId, course), known: true };
  } catch (e) {
    logError("planRead", e);
    return { enrollment: null, known: false };
  }
}

/**
 * What every screen that shows a plan needs: who is reading, what they chose,
 * what day it is where they are, and whether the database answered.
 *
 * Wrapped in React's `cache`, so the study layout (which wants the header's
 * countdown) and Today (which wants all of it) share one pair of queries
 * rather than each paying for their own.
 */
export type PlanContext = EnrollmentRead & {
  /** The signed-in reader, or null. */
  userId: string | null;
  /** The reader's saved zone, or UTC until they have one. */
  tz: string;
  /** Today, in that zone: `2026-09-16`. */
  today: string;
};

/**
 * The session and the repository behind it, once per request.
 *
 * Split out so the two reads below can be asked for separately: a screen that
 * wants the plan and not the zone (or the other way round) pays for one query
 * and not two, and a screen that wants both still makes them at the same time
 * rather than one after the other — `cache` hands the second caller the same
 * promise, so the second `await` here is free.
 */
const readSession = cache(
  async (): Promise<{ userId: string | null; repo: StudyRepo | null }> => {
    // A visitor with no auth cookie has no session to verify, and asking
    // Supabase anyway would cost a round trip per page view for every one of
    // them — the study layout renders on pages reachable signed out.
    if (!hasSupabaseSession(await cookies())) return { userId: null, repo: null };
    const user = await currentUser();
    if (!user) return { userId: null, repo: null };
    try {
      return { userId: user.id, repo: drizzleRepo(getDb()) };
    } catch (e) {
      logError("readSession", e);
      return { userId: user.id, repo: null };
    }
  },
);

/**
 * What the two form screens ask for, and nothing else.
 *
 * Deliberately not `readPlanContext`: Start and Settings ask the reader when
 * their exam is and which plan they are on, and neither answer depends on
 * what day it is where they are. Pulling the profile for them would be a
 * second query for a field no line on either screen prints.
 */
export const readEnrollment = cache(
  async (course: string): Promise<EnrollmentRead> => {
    const { userId, repo } = await readSession();
    if (!userId || !repo) return { enrollment: null, known: false };
    return planRead(repo, userId, course);
  },
);

/**
 * The profile row, once per request, with a failure turned into empty.
 *
 * Nothing on it is load-bearing the way a plan is: the zone costs the reader
 * an hour at a midnight and the name costs them two letters in the header, so
 * a profile that will not read falls back rather than taking `known` down
 * with it. Both fields come off one query — they are one row — which is why
 * the header asking for the name is free on a page that already wanted the
 * zone.
 */
const readProfile = cache(async (): Promise<Profile> => {
  const { userId, repo } = await readSession();
  if (!userId || !repo) return EMPTY_PROFILE;
  return repo.getProfile(userId).catch((e) => {
    logError("readProfile", e);
    return EMPTY_PROFILE;
  });
});

/**
 * The reader's saved zone, or UTC.
 *
 * Exported for the one caller that wants the zone and nothing else: rating a
 * card has to write the due day in the reader's zone, and it has no use for
 * the plan. `readPlanContext` would read the enrollment too — a second query
 * per rating, on a screen where a reader files one every few seconds. It
 * still goes through the one cached profile above, so a page that has
 * already read the row pays nothing for asking again.
 */
export const readTimezone = cache(async (): Promise<string> => {
  return (await readProfile()).timezone ?? "UTC";
});

/**
 * What the reader has asked to be called, or null.
 *
 * The study layout reads it for the header's initials and Settings reads it
 * to fill its own field; both go through the one cached profile above, so the
 * two of them are one query.
 */
export const readDisplayName = cache(async (): Promise<string | null> => {
  return (await readProfile()).displayName;
});

export const readPlanContext = cache(
  async (course: string): Promise<PlanContext> => {
    const { userId } = await readSession();
    // Both at once: they are two different tables and neither answer depends
    // on the other, and this runs on every study page.
    const [read, tz] = await Promise.all([readEnrollment(course), readTimezone()]);
    return { userId, ...read, tz, today: todayIn(tz) };
  },
);
