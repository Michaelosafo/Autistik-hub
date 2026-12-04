"use client";

import { useEffect, useState } from "react";

type Match = {
  id: string; tour: string; date: string | null; player1: string; player2: string;
  player1Rank: number | null; player2Rank: number | null;
  player1Country: string | null; player2Country: string | null;
  tournament: string; country: string; surface: string; round: string; h2h: string;
  h2hSummary: { matchCount: number | null; player1Wins: number | null; player2Wins: number | null };
  status: string;
};

export default function TennisBoard() {
  const [matches, setMatches] = useState<Match[]>([]);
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
      setProviderCounts(data.providerCounts || null);
      setProviders(data.providers || null);
      setLastUpdated(new Date().toLocaleString("en-GB", { timeZone: "Africa/Accra" }));
      if (Array.isArray(data.errors) && data.errors.length) setError(data.errors.join(" · "));
      else if (!(data.matches || []).length) setError("No upcoming ATP/WTA fixtures were returned. Check the free API connection and coverage.");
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
        <small className="muted">FREE DATA PHASE · Fixtures · rankings · head-to-head · tournament and surface details</small>
        <small className="muted">No paid odds feed or paid prediction model is used in this phase. AUTISTIK will display source statistics only and will not invent picks.</small>
      </div>
      <div className="notice stack" style={{ gap: 5 }}>
        <b>Free provider connection</b>
        <small className="muted">Tennis API key: {status?.apiKeyConfigured ? "configured" : "not configured"}</small>
        <small className="muted">Plan: {status?.plan || "Checking…"}</small>
        <small className="muted">Allowance: {status?.dailyAllowance || "Checking…"}</small>
        <small className="muted">Statistics: {status?.statisticsProvider || "Checking…"}</small>
        <small className="muted">Odds: {status?.oddsProvider || "Checking…"}</small>
      </div>
      <button className="btn primary" type="button" disabled={busy} onClick={() => void scan()}>
        {busy ? "Loading ATP and WTA data…" : "Refresh tennis fixtures and stats"}
      </button>
      {busy && <small className="muted">Checking ATP and WTA. Results are cached for ten minutes to conserve the free daily request allowance.</small>}
      {lastUpdated && <small className="muted">Last refresh: {lastUpdated} · Ghana time · {matches.length} fixtures</small>}
      {providerCounts && <small className="muted">ATP: {providerCounts.atp} · WTA: {providerCounts.wta}</small>}
      {error && <div className="notice warn">{error}</div>}
      <div className="notice stack" style={{ gap: 5 }}>
        <b>Next development phase</b>
        <small className="muted">First validate fixture, ranking and H2H coverage. Then add AUTISTIK's own transparent tennis rating model. A separate odds API will be connected later, without changing this free statistics feed.</small>
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <b>Upcoming ATP/WTA fixtures ({matches.length})</b>
        {matches.length ? matches.map(row => (
          <article key={row.id} className="card stack" style={{ padding: 14, gap: 9, minWidth: 0, border: "1px solid var(--line, #d8dce5)", borderRadius: 14 }}>
            <div className="stack" style={{ gap: 4 }}>
              <small className="muted" style={{ fontWeight: 700 }}>{row.tour} · {row.tournament} · {row.surface}</small>
              <b style={{ fontSize: 16 }}>{row.player1} <span className="muted">vs</span> {row.player2}</b>
              <small className="muted">{dateLabel(row.date)} · {row.round || row.status}</small>
            </div>
            <div className="notice stack" style={{ gap: 4, padding: 10 }}>
              <b>Player information</b>
              <small>{row.player1}: ranking {rank(row.player1Rank)}{row.player1Country ? " · " + row.player1Country : ""}</small>
              <small>{row.player2}: ranking {rank(row.player2Rank)}{row.player2Country ? " · " + row.player2Country : ""}</small>
              <small className="muted">Head-to-head: {row.h2h}</small>
              {row.h2hSummary?.matchCount != null && <small className="muted">Meetings: {row.h2hSummary.matchCount}</small>}
            </div>
          </article>
        )) : !busy && <small className="muted">No fixtures loaded. Add the free API key to Vercel to begin.</small>}
      </div>
      {providers && <small className="muted">{providers.fixtures} · {providers.statistics} · {providers.odds}</small>}
      <small className="muted">Provider data may have gaps. Missing rankings or H2H are shown as unavailable rather than estimated.</small>
    </section>
  );
}
