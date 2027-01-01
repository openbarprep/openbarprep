import { PublicFrame } from "@/components/public/PublicFrame";

/**
 * The forms sit in the public frame, one narrow column centred in it, so
 * signing in is a page of this site rather than a detour off it.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <PublicFrame>
      <div className="authwrap">
        <div className="authcol">{children}</div>
      </div>
    </PublicFrame>
  );
}
