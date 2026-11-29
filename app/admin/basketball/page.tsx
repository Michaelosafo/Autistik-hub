import { notFound } from "next/navigation";
import { adminState } from "@/lib/admin";
import BasketballBoard from "@/components/BasketballBoard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Basketball · AUTISTIK Hub", robots: { index: false, follow: false } };

/** Owner-only NBA scanner, separate from SPORT and SUPER. */
export default async function BasketballPage() {
  if (!(await adminState()).owner) notFound();
  return (
    <div className="stack">
      <header>
        <div className="dz-kick">OWNER · BASKETBALL</div>
        <h1>🏀 Basketball Value Scanner</h1>
        <p className="muted">NBA fixtures and recent team form, compared with The Odds API bookmaker prices.</p>
      </header>
      <BasketballBoard />
    </div>
  );
}
