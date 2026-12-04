"use client";

import { useEffect, useState } from "react";

type Match = {
  id: string; tour: string; date: string | null; player1: string; player2: string;
  player1Rank: number | null; player2Rank: number | null;
  player1Country: string | null; player2Country: string | null;
  tournament: string; country: string; surface: string; round: string; h2h: string;
  h2hSummary: { matchCount: number | null; player1Wins: number | null; player2Wins: number | null };
  status: string; modelAvailable: boolean; oddsAvailable: boolean; diagnostic: string;
};
type Signal = {
  id: string; date: string; tour: string; home: string; away: string; selection: string;
  counterSelection: string; modelProbability: number; bookmakerProbability: number;
  counterModelProbability: number; counterBookmakerProbability: number; odds: number;
  counterOdds: number; disagreement: number; bookmaker: string; tournament: string;
  surface: string; round: string; h2h: string;
};

export default function TennisBoard() {
  const [matches, setMatches] = useState<Match[]>([]);
  const [rows, setRows] = useState<Signal[]>([]);
  const [diagnostics, setDiagnostics] = useState<any[]>([]);
  const [providerCounts, setProviderCounts] = useState<any>(null);
  const [status, setStatus] = useState<any>(null);
  const [providers, setProviders] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState("");

  async function post(action: string) {
    const response = await fetch("/api/admin/tennis", {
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
      setMatches(Array.isArray(data.matches) ? data.matches : []);
      setRows(Array.isArray(data.rows) ? data.rows : []);
      setDiagnostics(Array.isArray(data.diagnostics) ? data.diagnostics : []);
      setProviderCounts(data.providerCounts || null);
      setProviders(data.providers || null);
      setLastUpdated(new Date().toLocaleString("en-GB", { timeZone: "Africa/Accra" }));
      if (Array.isArray(data.errors) && data.errors.length) setError(data.errors.join(" · "));
      else if (!(data.matches || []).length) setError("No upcoming ATP/WTA fixtures were returned. Check the RapidAPI subscription and provider coverage.");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    post("status").then(setStatus).catch(e => setError(e.message));
    void scan();
  }, []);

  const dateLabel = (date: string | null) => date
    ? new Date(date).toLocaleString("en-GB", { timeZone: "Africa/Accra", dateStyle: "medium", timeStyle: "short" }) + " · Ghana time"
    : "Start time TBA";
  const rank = (value: number | null) => value == null ? "Not supplied" : "#" + value;

  return (
    <section className="card stack" style={{ border: "2px solid var(--teal)", padding: 14 }}>
      <div className="stack" style={{ gap: 4 }}>
        <b>🎾 TENNIS · ATP + WTA</b>
        <small className="muted">RapidAPI Tennis · live data integration · bookmaker odds · independent model disagreement</small>
        <small className="muted">One strongest 40%+ counter-outcome per match. Disagreement is measured in percentage points, not a guaranteed chance of winning.</small>
      </div>
      <div className="notice stack" style={{ gap: 5 }}>
        <b>Provider connection</b>
        <small className="muted">RapidAPI key: {status?.apiKeyConfigured ? "configured" : "not configured"}</small>
        <small className="muted">Fixtures: {status?.fixtureProvider || "Checking…"}</small>
        <small className="muted">Statistics: {status?.statisticsProvider || "Checking…"}</small>
        <small className="muted">Odds: {status?.oddsProvider || "Checking…"}</small>
        <small className="muted">Independent prediction: {status?.predictionProvider || "Checking…"}</small>
      </div>
      <button className="btn primary" type="button" disabled={busy} onClick={() => void scan()}>
        {busy ? "Scanning ATP and WTA odds…" : "Refresh tennis stats, odds and disagreement"}
      </button>
      {busy && <small className="muted">Checking ATP and WTA fixtures, bookmaker prices and independent model probabilities. Results are cached for five minutes.</small>}
      {lastUpdated && <small className="muted">Last scan: {lastUpdated} · Ghana time · {matches.length} fixtures · {rows.length} qualifying signals</small>}
      {providerCounts && <small className="muted">ATP: {providerCounts.atp} · WTA: {providerCounts.wta}</small>}
      {error && <div className="notice warn">{error}</div>}
      <div className="stack" style={{ gap: 8 }}>
        <b>40%+ disagreement · strongest counter-outcome per match ({rows.length})</b>
        {rows.length ? rows.map((row, index) => (
          <article key={row.id} className="card stack" style={{ padding: 14, gap: 11, minWidth: 0, border: "1px solid var(--line, #d8dce5)", borderLeft: "4px solid #16a34a", borderRadius: 16 }}>
            <div className="stack" style={{ gap: 4 }}>
              <small className="muted" style={{ fontWeight: 700 }}>🎾 {row.tour} · PICK {index + 1} · {row.tournament} · {row.surface}</small>
              <b style={{ fontSize: 17 }}>{row.home} <span className="muted">vs</span> {row.away}</b>
              <small className="muted">{dateLabel(row.date)} · {row.round || "Round TBA"}</small>
            </div>
            <div className="notice stack" style={{ padding: 13, gap: 7, borderRadius: 12, borderLeft: "4px solid #d6a52c" }}>
              <b style={{ fontSize: 16 }}>Possible counter-outcome: {row.counterSelection}</b>
              <div>Counter-outcome rank: <b>1</b> · disagreement: <b>{row.disagreement.toFixed(1)} percentage points</b></div>
              <div>AUTISTIK estimated chance: <b>{row.counterModelProbability.toFixed(1)}%</b> · fair odds: <b>{row.counterModelProbability > 0 ? (100 / row.counterModelProbability).toFixed(2) : "N/A"}</b></div>
              <small className="muted">Market-favoured source: {row.selection} · model {row.modelProbability.toFixed(1)}% vs bookmaker {row.bookmakerProbability.toFixed(1)}% · {row.bookmaker} odds {row.odds.toFixed(2)}</small>
              <small className="muted">Counter odds: {row.counterOdds.toFixed(2)} · bookmaker probability {row.counterBookmakerProbability.toFixed(1)}%</small>
            </div>
            <div className="notice stack" style={{ padding: 10, gap: 4 }}>
              <small>Head-to-head: {row.h2h || "Not supplied"}</small>
              <small className="muted">Model disagreement is a comparison of independent model probability against no-vig bookmaker probability. It is not a prediction guarantee.</small>
            </div>
          </article>
        )) : !busy && <div className="notice stack" style={{ gap: 5 }}>
          <b>No qualifying 40%+ tennis signals right now.</b>
          <small className="muted">This can mean no match has enough odds/model coverage, or no disagreement reached the threshold. The scanner will not manufacture percentages.</small>
        </div>}
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <b>Upcoming ATP/WTA fixtures checked ({matches.length})</b>
        {matches.length ? matches.map(row => (
          <article key={row.id} className="card stack" style={{ padding: 12, gap: 7, minWidth: 0, border: "1px solid var(--line, #d8dce5)", borderRadius: 13 }}>
            <div className="stack" style={{ gap: 3 }}>
              <small className="muted" style={{ fontWeight: 700 }}>{row.tour} · {row.tournament} · {row.surface}</small>
              <b>{row.player1} <span className="muted">vs</span> {row.player2}</b>
              <small className="muted">{dateLabel(row.date)} · {row.round || row.status}</small>
            </div>
            <div className="notice stack" style={{ gap: 4, padding: 9 }}>
              <small>{row.player1}: ranking {rank(row.player1Rank)}{row.player1Country ? " · " + row.player1Country : ""}</small>
              <small>{row.player2}: ranking {rank(row.player2Rank)}{row.player2Country ? " · " + row.player2Country : ""}</small>
              <small className="muted">Head-to-head: {row.h2h}</small>
              <small className="muted">Odds: {row.oddsAvailable ? "available" : "not supplied"} · Independent model: {row.modelAvailable ? "available" : "not available"}</small>
              <small className="muted">{row.diagnostic}</small>
            </div>
          </article>
        )) : !busy && <small className="muted">No fixtures loaded. Check the RapidAPI key and subscription.</small>}
      </div>
      {providers && <small className="muted">{providers.fixtures} · {providers.statistics} · {providers.odds} · {providers.predictions}</small>}
      {diagnostics.length > 0 && <details>
        <summary>Scan diagnostics · {diagnostics.length} fixtures checked</summary>
        <div className="stack" style={{ gap: 6, marginTop: 8 }}>
          {diagnostics.map((item: any, i: number) => <small className="muted" key={i}>{item.fixture}: {item.reason}</small>)}
        </div>
      </details>}
      <small className="muted">On the RapidAPI Tennis API, independent SportsAPI365 model probabilities require ULTRA or MEGA. FREE/PRO can return fixtures and odds but not the independent model; those matches are shown as unavailable rather than assigned invented disagreement.</small>
    </section>
  );
}
