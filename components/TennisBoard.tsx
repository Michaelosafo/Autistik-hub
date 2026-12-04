"use client";

import { useEffect, useState } from "react";

type Match = {
  id: string; tour: string; date: string | null; player1: string; player2: string;
  tournament: string; country: string; surface: string; round: string; h2h: string;
  h2hSummary: any; bookmaker: string; player1Odds: number | null; player2Odds: number | null;
  player1Model: number | null; player2Model: number | null; player1Book: number | null; player2Book: number | null;
  disagreement: number | null; selection: string | null; counterSelection: string | null;
  counterOdds: number | null; counterModel: number | null; oddsAvailable: boolean; modelAvailable: boolean;
};

export default function TennisBoard() {
  const [matches, setMatches] = useState<Match[]>([]);
  const [rows, setRows] = useState<Match[]>([]);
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
      setProviderCounts(data.providerCounts || null);
      setProviders(data.providers || null);
      setLastUpdated(new Date().toLocaleString("en-GB", { timeZone: "Africa/Accra" }));
      if (Array.isArray(data.errors) && data.errors.length) setError(data.errors.join(" · "));
      else if (!(data.matches || []).length) setError("No upcoming ATP/WTA fixtures were returned. Check the API connection and provider coverage.");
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
  const price = (value: number | null) => value == null ? "—" : value.toFixed(2);

  return (
    <section className="card stack" style={{ border: "2px solid var(--teal)", padding: 14 }}>
      <div className="stack" style={{ gap: 4 }}>
        <b>🎾 TENNIS · ATP + WTA</b>
        <small className="muted">Fixtures and head-to-head: Tennis API · Odds: pre-match bookmaker feed · ATP and WTA scanned separately</small>
        <small className="muted">The scanner only displays a 40%+ disagreement pick when the provider supplies a usable model probability and two-sided odds. Missing model data is never guessed.</small>
      </div>
      <div className="notice stack" style={{ gap: 5 }}>
        <b>Provider connection</b>
        <small className="muted">Tennis API key: {status?.apiKeyConfigured ? "configured" : "not configured"}</small>
        <small className="muted">Fixtures: {status?.fixtureProvider || "Checking…"}</small>
        <small className="muted">Statistics: {status?.statisticsProvider || "Checking…"}</small>
        <small className="muted">Odds: {status?.oddsProvider || "Checking…"}</small>
        <small className="muted">Model: {status?.modelProvider || "Checking…"}</small>
      </div>
      <button className="btn primary" type="button" disabled={busy} onClick={() => void scan()}>
        {busy ? "Scanning ATP and WTA fixtures…" : "Scan upcoming tennis matches"}
      </button>
      {busy && <small className="muted">Checking both tours, recent head-to-head records and available pre-match odds. Results are cached for five minutes to conserve API requests.</small>}
      {lastUpdated && <small className="muted">Last scan: {lastUpdated} · Ghana time · {matches.length} fixtures · {rows.length} qualifying picks</small>}
      {providerCounts && <small className="muted">ATP: {providerCounts.atp} · WTA: {providerCounts.wta}</small>}
      {error && <div className="notice warn">{error}</div>}
      <div className="stack" style={{ gap: 8 }}>
        <b>40%+ disagreement · strongest pick per match ({rows.length})</b>
        {rows.length ? rows.map((row, index) => (
          <article key={row.id} className="card stack" style={{ padding: 14, gap: 12, minWidth: 0, border: "1px solid var(--line, #d8dce5)", borderLeft: "4px solid #16a34a", borderRadius: 16, background: "var(--surface, #fff)" }}>
            <div className="stack" style={{ gap: 5 }}>
              <small className="muted" style={{ fontWeight: 700, letterSpacing: ".04em" }}>{row.tour} MATCH · PICK {index + 1}</small>
              <b style={{ fontSize: 17, lineHeight: 1.35 }}>{row.player1} <span className="muted">vs</span> {row.player2}</b>
              <small className="muted">{row.tournament} · {row.surface} · {dateLabel(row.date)}</small>
            </div>
            <div className="notice stack" style={{ padding: 14, gap: 8, borderRadius: 14, borderLeft: "4px solid #d6a52c" }}>
              <b style={{ fontSize: 16 }}>AUTISTIK pick: {row.selection}</b>
              <div>Disagreement: <b>{Number(row.disagreement).toFixed(1)} percentage points</b></div>
              <div>Model probability: <b>{Number(row.player1Model != null && row.selection === row.player1 ? row.player1Model : row.player2Model).toFixed(1)}%</b></div>
              <small className="muted">Counter-outcome: {row.counterSelection} · odds {price(row.counterOdds)}</small>
              <small className="muted">Bookmaker: {row.bookmaker} · {row.player1}: {price(row.player1Odds)} · {row.player2}: {price(row.player2Odds)}</small>
            </div>
            <div className="notice stack" style={{ padding: 10, gap: 5, borderRadius: 10 }}>
              <small>Head-to-head: {row.h2h} · {row.h2hSummary?.matchCount ?? "—"} meetings in provider summary</small>
              <small className="muted">Model: {row.player1Model?.toFixed(1)}% / {row.player2Model?.toFixed(1)}% · Bookmaker no-vig: {row.player1Book?.toFixed(1) ?? "—"}% / {row.player2Book?.toFixed(1) ?? "—"}%</small>
            </div>
          </article>
        )) : !busy && <small className="muted">No 40%+ model disagreement picks are available yet. Fixtures and odds can still appear below while the model feed is unavailable or below threshold.</small>}
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <b>Upcoming ATP/WTA fixtures ({matches.length})</b>
        {matches.length ? matches.map(row => (
          <div key={row.id} className="notice stack" style={{ gap: 4 }}>
            <small className="muted">{row.tour} · {row.tournament} · {row.surface}</small>
            <b>{row.player1} vs {row.player2}</b>
            <small className="muted">{dateLabel(row.date)} · H2H {row.h2h}</small>
            <small className="muted">{row.oddsAvailable ? row.bookmaker + " · " + price(row.player1Odds) + " / " + price(row.player2Odds) : "Pre-match odds not available yet"}</small>
            <small className="muted">{row.modelAvailable ? "Model probabilities available" : "Model probabilities not supplied by current API plan"}</small>
          </div>
        )) : !busy && <small className="muted">No fixtures loaded. Configure the API key to begin.</small>}
      </div>
      {providers && <small className="muted">{providers.fixtures} · {providers.statistics} · {providers.odds} · {providers.model}</small>}
      <small className="muted">Disagreement is the absolute gap between the provider model probability and bookmaker no-vig probability, measured in percentage points. It is not a guarantee of winning. Confirm prices before staking.</small>
    </section>
  );
}
