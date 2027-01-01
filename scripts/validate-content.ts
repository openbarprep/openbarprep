import { listCourses } from "../src/lib/content/course";
import { validateCourse } from "../src/lib/content/validate";

let bad = 0;
for (const id of listCourses()) {
  const r = validateCourse(id);
  console.log(id, r.counts, r.ok ? "ok" : "FAIL");
  r.errors.forEach((e) => console.log("  -", e));
  if (!r.ok) bad++;
}
process.exit(bad ? 1 : 0);
