import { notFound } from "next/navigation";
import { adminState } from "@/lib/admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Hockey · AUTISTIK Hub", robots: { index: false, follow: false } };

/** Owner-only Hockey workspace. Provider integration will be connected separately. */
export default async function HockeyPage() {
  if (!(await adminState()).owner) notFound();
  return (
    <div className="stack">
      <header>
        <div className="dz-kick">OWNER · HOCKEY</div>
        <h1>🏒 Hockey Scanner</h1>
        <p className="muted">NHL fixtures, team statistics, bookmaker odds and AUTISTIK disagreement signals.</p>
      </header>
      <section className="card stack" style={{ border: "2px solid var(--teal)", padding: 14 }}>
        <b>Hockey workspace created</b>
        <div className="notice stack">
          <b>Provider setup required</b>
          <small className="muted">Connect an API-Sports Hockey subscription and add its server-side API key in Vercel before enabling live fixtures, statistics and odds.</small>
        </div>
        <p className="muted">The live NHL scanner, odds matching and disagreement calculations have not been enabled yet. This page will not display invented fixtures or signals.</p>
      </section>
    </div>
  );
}
