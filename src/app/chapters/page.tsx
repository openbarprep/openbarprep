import { redirect } from "next/navigation";

// The site has one course, so the old address without a course in it lands
// on that course's page.
export default function Page() {
  redirect("/mpre/chapters");
}
