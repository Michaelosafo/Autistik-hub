import { notFound } from "next/navigation";
import { adminState } from "@/lib/admin";
import TennisBoard from "@/components/TennisBoard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tennis · AUTISTIK Hub", robots: { index: false, follow: false } };

/** Owner-only ATP/WTA scanner, independent from SPORT, SUPER and Basketball. */
export default async function TennisPage() {
  if (!(await adminState()).owner) notFound();
  return (
    <div className="stack">
      <header>
        <div className="dz-kick">OWNER · TENNIS</div>
        <h1>🎾 Tennis Value Scanner</h1>
        <p className="muted">ATP and WTA fixtures, head-to-head statistics and bookmaker odds in a separate scanner.</p>
      </header>
      <TennisBoard />
    </div>
  );
}
