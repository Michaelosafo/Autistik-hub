"use client";

import { useEffect, useState } from "react";

type Row = {
  id: string; date: string; home: string; away: string; selection: string; market: string;
  bookmaker: string; odds: number; modelProbability: number; bookmakerProbability: number;
  counterSelection: string | null; counterOdds: number | null; counterModelProbability: number; counterBookmakerProbability: number | null;
  disagreement: number; expectedHome: number; expectedAway: number; expectedTotal: number;
  homeForm: string[]; awayForm: string[]; bookmakersCompared: number;
};

export default function BasketballBoard() {
  const [rows, setRows] = useState<Row[]>([]);
  const [diagnostics, setDiagnostics] = useState<any[]>([]);
  const [fixtures, setFixtures] = useState<any[]>([]);
  const [providers, setProviders] = useState<any>(null);
  const [status, setStatus] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState("");

  async function post(action: string) {
    const response = await fetch("/api/admin/basketball", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) throw new Error(data.error || "Request failed (" + response.status + ").");
    return data;
  }
  async function scan() {
    setBusy(true); setError("");
    try {
      const data = await post("scan");
      setRows(Array.isArray(data.rows) ? data.rows : []);
      setDiagnostics(Array.isArray(data.diagnostics) ? data.diagnostics : []);
      setFixtures(Array.isArray(data.fixtures) ? data.fixtures : []);
      setProviders(data.providers || null);
      setLastUpdated(new Date().toLocaleString("en-GB", { timeZone: "Africa/Accra" }));
      if (!(data.rows || []).length) {
        setError(data.fixturesFound
          ? "NBA fixtures were checked, but none reached the above-40% disagreement threshold with a matched odds price and enough recent statistics."
          : "No upcoming NBA fixtures were returned for the current season.");
      }
      if (Array.isArray(data.errors) && data.errors.length) setError((data.errors.slice(0, 2)).join(" · "));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    post("status").then(setStatus).catch(e => setError(e.message));
    // Load the NBA fixture list automatically when the owner opens the board.
    void scan();
  }, []);

  return (
    <section className="card stack" style={{ border: "2px solid var(--teal)", padding: 14 }}>
      <div className="stack" style={{ gap: 4 }}>
        <b>🏀 BASKETBALL · NBA ONLY</b>
        <small className="muted">Fixtures/statistics: API Ninjas · Odds: HoopsAPI · up to five bookmakers</small>
        <small className="muted">One strongest disagreement selection per match. Only matches with disagreement above 40% are displayed; each match shows its actual disagreement percentage.</small>
      </div>
      <div className="notice stack" style={{ gap: 5 }}>
        <b>Provider connection</b>
        <small className="muted">API Ninjas key: {status?.basketballKeyConfigured ? "configured" : "not configured"}</small>
        <small className="muted">HoopsAPI key: {status?.oddsKeyConfigured ? "configured" : "not configured"}</small>
        <small className="muted">NBA odds feed: HoopsAPI · moneyline, spread and totals</small>
      </div>
      <button className="btn primary" type="button" disabled={busy} onClick={() => void scan()}>
        {busy ? "Scanning NBA fixtures and odds…" : "Scan upcoming NBA matches"}
      </button>
      {busy && <small className="muted">Checking the next seven days, recent team results and HoopsAPI bookmaker markets. Odds are cached for 10 minutes to conserve API requests.</small>}
      {lastUpdated && <small className="muted">Last scan: {lastUpdated} · Ghana time · {rows.length} qualifying matches</small>}
      {error && <div className="notice warn">{error}</div>}
      <div className="stack" style={{ gap: 8 }}>
        <b>Upcoming NBA fixtures checked ({fixtures.length})</b>
        {fixtures.length ? fixtures.map((item: any, index: number) => (
          <div key={item.fixture + "-" + index} className="notice stack" style={{ gap: 3 }}>
            <b>{item.fixture}</b>
            <small className="muted">{item.date ? new Date(item.date).toLocaleString("en-GB", { timeZone: "Africa/Accra", dateStyle: "medium", timeStyle: "short" }) + " Ghana time · " : ""}{item.oddsMatched ? "Odds matched" : "No matching odds event"}</small>
            <small className="muted">{item.reason}{item.bookmakers?.length ? " · " + item.bookmakers.join(", ") : ""}</small>
          </div>
        )) : !busy && <small className="muted">The fixture provider returned no upcoming NBA games for the checked dates. Expand scan diagnostics below for provider errors.</small>}
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <b>Above 40% disagreement · strongest pick per fixture ({rows.length})</b>
        {rows.length ? rows.map((row, index) => (
          <article key={row.id} className="card stack" style={{ padding: 14, gap: 12, minWidth: 0, border: "1px solid var(--line, #d8dce5)", borderLeft: "4px solid #16a34a", borderRadius: 16, background: "var(--surface, #fff)" }}>
            <div className="stack" style={{ gap: 5 }}>
              <small className="muted" style={{ fontWeight: 700, letterSpacing: ".04em" }}>NBA MATCH · PICK {index + 1}</small>
              <b style={{ fontSize: 17, lineHeight: 1.35 }}>{row.home} <span className="muted">vs</span> {row.away}</b>
              <small className="muted">{new Date(row.date).toLocaleString("en-GB", { timeZone: "Africa/Accra", dateStyle: "medium", timeStyle: "short" })} · Ghana time</small>
            </div>
            <div className="stack" style={{ gap: 8 }}>
              <div className="notice stack" style={{ padding: 12, gap: 8, borderRadius: 12, background: "var(--surface-2, #eef8f6)", border: "1px solid rgba(22,163,74,.25)" }}>
                <b style={{ color: "var(--success, #16834a)" }}>BET ON</b>
                <b style={{ fontSize: 16, lineHeight: 1.35 }}>{row.selection} <span className="muted">· {row.market.toUpperCase()}</span></b>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
                  <div><small className="muted">Odds</small><b style={{ display: "block", fontSize: 18 }}>{Number(row.odds).toFixed(2)}</b></div>
                  <div><small className="muted">Model probability</small><b style={{ display: "block", fontSize: 18 }}>{row.modelProbability.toFixed(1)}%</b></div>
                  <div><small className="muted">Market no-vig</small><b>{row.bookmakerProbability.toFixed(1)}%</b></div>
                  <div><small className="muted">Bookmaker</small><b>{row.bookmaker}</b></div>
                </div>
              </div>
              <div className="notice stack" style={{ padding: 12, gap: 8, borderRadius: 12, background: "var(--surface-2, #f4f4f8)", border: "1px solid var(--line, #d8dce5)" }}>
                <b>COUNTER</b>
                <b style={{ fontSize: 16, lineHeight: 1.35 }}>{row.counterSelection || "Opposite outcome unavailable"}</b>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
                  <div><small className="muted">Counter odds</small><b style={{ display: "block", fontSize: 18 }}>{row.counterOdds != null ? Number(row.counterOdds).toFixed(2) : "N/A"}</b></div>
                  <div><small className="muted">Model probability</small><b style={{ display: "block", fontSize: 18 }}>{Number(row.counterModelProbability).toFixed(1)}%</b></div>
                  <div><small className="muted">Market no-vig</small><b>{row.counterBookmakerProbability != null ? Number(row.counterBookmakerProbability).toFixed(1) + "%" : "N/A"}</b></div>
                </div>
              </div>
            </div>
            <div className="notice stack" style={{ padding: 10, gap: 5, borderRadius: 10 }}>
              <b style={{ color: "var(--success, #16834a)" }}>Disagreement: {row.disagreement.toFixed(1)}%</b>
              <small>Estimated score: {row.home} {row.expectedHome} – {row.expectedAway} {row.away} · Total {row.expectedTotal}</small>
              <small className="muted">Recent form · Home [{row.homeForm.join(", ")}] · Away [{row.awayForm.join(", ")}]</small>
              <small className="muted">Compared across {row.bookmakersCompared} bookmaker(s).</small>
            </div>
          </article>
        ))        )) : !busy && <small className="muted">No qualifying above-40% picks yet. A blank result is not a prediction; check provider setup and diagnostics.</small>}
      </div>
      {providers && <small className="muted">{providers.fixtures} · {providers.statistics} · {providers.odds}</small>}
      {diagnostics.length > 0 && <details>
        <summary>Scan diagnostics · {diagnostics.length} fixtures checked</summary>
        <div className="stack" style={{ gap: 7, marginTop: 8 }}>
          {diagnostics.map((item: any, i: number) => (
            <small className="muted" key={i}>{item.fixture}: {item.statsError || item.oddsError || (item.qualifies ? "above-40% qualifying pick found" : "40% or below, or no usable odds")}{item.bookmakers?.length ? " · " + item.bookmakers.join(", ") : ""}</small>
          ))}
        </div>
      </details>}
      <small className="muted">The model is an estimate based on recent completed-game scoring, not a guarantee. The 40% threshold is a disagreement measure, not a 40% chance of winning. Confirm odds before staking.</small>
    </section>
  );
}
