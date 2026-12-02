"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Fixture = {
  id: number; date: string; status: string; competition?: string;
  league?: { name?: string; country?: string };
  home: { id: number; name: string; logo?: string };
  away: { id: number; name: string; logo?: string };
  score?: { home: number; away: number } | null;
};
type RatedMatch = {
  fixture: Fixture; best: any | null; markets: any[];
  diagnostic: any | null; scannedAt?: string;
  actualScore?: { home: number; away: number } | null;
  actualStatus?: string | null;
};
const normStatus = (value: any) => String(value || "").trim().toLowerCase();
const isFinished = (value: any) => /finished|full.?time|after extra time|after penalties|\bft\b|\baet\b|\bpen\b/i.test(String(value || ""));
const ghanaDate = (value = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Accra", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(value);
  const part = (type: string) => parts.find(x => x.type === type)?.value || "";
  return part("year") + "-" + part("month") + "-" + part("day");
};
const ratingFor = (row: any) => {
  const p = Math.max(0, Math.min(100, Number(row.probability) || 0));
  const ev = Math.max(0, Math.min(100, Number(row.ev) || 0));
  const edge = Math.max(0, Math.min(40, Number(row.edge) || 0));
  return Math.round(p * .6 + ev * .25 + edge / 40 * 15);
};
function settle(row: any, match: RatedMatch): "WON" | "LOST" | "PUSH" | "PENDING" | "N/A" {
  const score = match.actualScore || match.fixture.score;
  const status = match.actualStatus || match.fixture.status;
  if (!isFinished(status)) return "PENDING";
  if (!score || !Number.isFinite(Number(score.home)) || !Number.isFinite(Number(score.away))) return "N/A";
  const h = Number(score.home), a = Number(score.away), total = h + a;
  const selection = String(row.selection || "").trim();
  const market = String(row.market || "").toLowerCase();
  if (/both teams|btts/i.test(market)) {
    const yes = h > 0 && a > 0;
    return (/\bno\b/i.test(selection) ? !yes : yes) ? "WON" : "LOST";
  }
  const totalPick = selection.match(/^(over|under)\s+(\d+(?:\.\d+)?)/i);
  if (totalPick) {
    const line = Number(totalPick[2]);
    if (total === line) return "PUSH";
    return (totalPick[1].toLowerCase() === "over" ? total > line : total < line) ? "WON" : "LOST";
  }
  const handicap = selection.match(/^(home|away)\s+([+-]\d+(?:\.\d+)?)/i);
  if (handicap) {
    const homePick = handicap[1].toLowerCase() === "home";
    const adjusted = (homePick ? h - a : a - h) + Number(handicap[2]);
    return adjusted === 0 ? "PUSH" : adjusted > 0 ? "WON" : "LOST";
  }
  const result = h > a ? "home" : a > h ? "away" : "draw";
  const s = selection.toLowerCase();
  const won = /^(home win|home\s*\(1\)|1\b)/i.test(s) || s === "home" || s === match.fixture.home.name.toLowerCase() ? result === "home"
    : /^(away win|away\s*\(2\)|2\b)/i.test(s) || s === "away" || s === match.fixture.away.name.toLowerCase() ? result === "away"
    : /^(draw|the draw|x\b)/i.test(s) ? result === "draw" : null;
  return won == null ? "N/A" : won ? "WON" : "LOST";
}

export default function DailyValueBets() {
  const [ratedMatches, setRatedMatches] = useState<RatedMatch[]>([]);
  const [diagnostics, setDiagnostics] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [scanDate, setScanDate] = useState(ghanaDate());
  const [savedDates, setSavedDates] = useState<string[]>([]);
  const [activeSession, setActiveSession] = useState<"all" | "disagreement" | "positive">("all");
  const [disagreementBand, setDisagreementBand] = useState("0");
  const [showAllMarkets, setShowAllMarkets] = useState(false);
  const [savedAt, setSavedAt] = useState("");
  const [lastSource, setLastSource] = useState<"saved" | "new" | "rescan">("saved");
  const started = useRef(false);

  async function post(action: string, body: any = {}) {
    const response = await fetch("/api/admin/sport", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, ...body })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) throw new Error(data.error || "Request failed (HTTP " + response.status + ").");
    return data;
  }

  async function refreshDates() {
    const data = await post("valueScanDates");
    setSavedDates(Array.isArray(data.dates) ? data.dates.map((x: any) => String(x.scan_date)).filter(Boolean) : []);
  }

  function applySaved(data: any) {
    const matches: RatedMatch[] = (Array.isArray(data.rows) ? data.rows : []).map((row: any) => {
      const fixture = row.fixture as Fixture;
      const markets = Array.isArray(row.results) ? row.results : [];
      const sorted = [...markets].sort((a: any, b: any) => Number(b.counterMarketAnalysis?.gapPoints || 0) - Number(a.counterMarketAnalysis?.gapPoints || 0));
      return {
        fixture, markets: sorted, best: sorted[0] || null,
        diagnostic: Array.isArray(row.diagnostics) ? row.diagnostics[0] || null : null,
        scannedAt: row.scanned_at, actualScore: row.actual_score || fixture.score || null,
        actualStatus: row.actual_status || fixture.status || null
      };
    }).filter((x: RatedMatch) => x.fixture?.id);
    setRatedMatches(matches);
    setDiagnostics(matches.map(x => x.diagnostic).filter(Boolean));
    const latest = (data.rows || []).map((x: any) => x.scanned_at).filter(Boolean).sort().at(-1) || "";
    setSavedAt(latest);
  }

  async function loadSaved(date: string) {
    const data = await post("savedValueScan", { date });
    if (Number(data.saved) > 0) {
      applySaved(data);
      setLastSource("saved");
      return true;
    }
    return false;
  }

  async function runDailyScan(dayFixtures: Fixture[], date: string, rescan = false) {
    setBusy(true); setError(""); setProgress("Preparing scan…");
    let allRows: any[] = [], allDiagnostics: any[] = [];
    try {
      for (let i = 0; i < dayFixtures.length; i += 2) {
        const batch = dayFixtures.slice(i, i + 2);
        setProgress("Analysing selected-day matches · " + Math.min(i + batch.length, dayFixtures.length) + " / " + dayFixtures.length);
        const data = await post("valueScan", { fixtures: batch });
        allRows = allRows.concat(Array.isArray(data.rows) ? data.rows : []);
        allDiagnostics = allDiagnostics.concat(Array.isArray(data.diagnostics) ? data.diagnostics : []);
        if (i + 2 < dayFixtures.length) await new Promise(resolve => setTimeout(resolve, 350));
      }
      const byId = new Map<number, any[]>();
      for (const row of allRows) {
        const id = Number(row.fixtureId);
        if (!id) continue;
        const list = byId.get(id) || [];
        list.push(row); byId.set(id, list);
      }
      const results: RatedMatch[] = dayFixtures.map(fixture => {
        const markets = (byId.get(Number(fixture.id)) || []).filter((row: any) =>
          row.modelSupported && Number.isFinite(Number(row.probability)) && Number(row.probability) > 0 &&
          Number.isFinite(Number(row.odds)) && Number(row.odds) > 1
        ).map((row: any) => ({ ...row, rating: ratingFor(row) }))
          .sort((a: any, b: any) => Number(b.counterMarketAnalysis?.gapPoints || 0) - Number(a.counterMarketAnalysis?.gapPoints || 0) || b.rating - a.rating);
        const diagnostic = allDiagnostics.find((d: any) => String(d.fixture || "").toLowerCase() === (fixture.home.name + " vs " + fixture.away.name).toLowerCase()) || null;
        return { fixture, markets, best: markets[0] || null, diagnostic };
      }).sort((a, b) => (Number(b.best?.counterMarketAnalysis?.gapPoints || 0) - Number(a.best?.counterMarketAnalysis?.gapPoints || 0)));
      const saved = await post("saveValueScan", { date, fixtures: dayFixtures, results: allRows, diagnostics: allDiagnostics });
      setRatedMatches(results); setDiagnostics(allDiagnostics); setSavedAt(new Date().toISOString());
      setLastSource(rescan ? "rescan" : "new");
      await refreshDates();
      if (!results.some(x => x.best)) setError("The fixtures were scanned and saved, but no supported model-and-bookmaker selection was returned. Open diagnostics to see why.");
      else setProgress("Saved " + saved.saved + " fixtures to SPORT history.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }

  async function loadDate(forceRescan = false) {
    setLoading(true); setError(""); setProgress(""); setRatedMatches([]); setDiagnostics([]);
    try {
      if (!forceRescan && await loadSaved(scanDate)) {
        setProgress("Loaded saved scan for " + scanDate + ". No new API scan was needed.");
        setLoading(false);
        return;
      }
      const data = await post("dailyFixtures", { date: scanDate });
      const matches = (Array.isArray(data.matches) ? data.matches : [])
        .filter((fixture: Fixture) => fixture?.id && fixture?.home?.name && fixture?.away?.name && fixture?.date)
        .sort((a: Fixture, b: Fixture) => Date.parse(a.date) - Date.parse(b.date));
      if (!matches.length) {
        setError("No fixtures were returned for " + scanDate + ". If this date was scanned before, check that its saved history is available.");
        return;
      }
      setLoading(false);
      await runDailyScan(matches, scanDate, forceRescan);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  }

  async function refreshActualResults() {
    setBusy(true); setError(""); setProgress("Checking completed fixtures against API-Football results…");
    try {
      const updated = await post("refreshValueResults", { date: scanDate });
      await loadSaved(scanDate);
      setProgress("Checked " + updated.fixtures + " fixtures; updated " + updated.updated + " saved match records.");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => { try { await refreshDates(); } catch (e) { setError((e as Error).message); } await loadDate(false); })();
  }, []);

  const minGap = Number(disagreementBand);
  const prepared = useMemo(() => ratedMatches.map(match => {
    const markets = [...match.markets].sort((a: any, b: any) => Number(b.counterMarketAnalysis?.gapPoints || 0) - Number(a.counterMarketAnalysis?.gapPoints || 0));
    return { ...match, markets, best: markets[0] || null };
  }), [ratedMatches]);
  const scored = prepared.flatMap(match => match.markets.map(row => ({ row, outcome: settle(row, match) })));
  const won = scored.filter(x => x.outcome === "WON").length;
  const lost = scored.filter(x => x.outcome === "LOST").length;
  const pending = scored.filter(x => x.outcome === "PENDING").length;
  const disagreementMatches = prepared.filter(match => match.markets.some((row: any) => Number(row.counterMarketAnalysis?.gapPoints || 0) >= minGap));
  const visibleMatches = activeSession === "disagreement" ? disagreementMatches : prepared;
  const matchesToShow = showAllMarkets || activeSession === "positive" ? visibleMatches : visibleMatches.map(match => ({
    ...match,
    markets: match.markets.slice(0, 1)
  }));
  const positiveCount = prepared.reduce((n, match) => n + match.markets.filter((row: any) => Number(row.ev) > 0).length, 0);
  const displayMatches = activeSession === "positive"
    ? matchesToShow.map(match => ({ ...match, markets: match.markets.filter((row: any) => Number(row.ev) > 0) })).filter(match => match.markets.length)
    : matchesToShow;

  const renderMarket = (row: any, match: RatedMatch, index: number) => {
    const gap = Number(row.counterMarketAnalysis?.gapPoints || 0);
    const outcome = settle(row, match);
    const positive = Number(row.ev) > 0;
    const statusColor = outcome === "WON" ? "#16834a" : outcome === "LOST" ? "#b42318" : "var(--muted)";
    return <div key={String(row.key || row.selection + index)} className="sb-top-r" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 7, padding: 12, minWidth: 0, overflowWrap: "anywhere", borderLeft: gap >= 40 ? "4px solid #16834a" : "4px solid #d69b28" }}>
      <b>{row.selection} · {row.market}</b>
      <div className="row" style={{ gap: 10, flexWrap: "wrap", fontSize: 13 }}>
        <span>Bookmaker <b>{Number(row.odds).toFixed(2)}</b> · {row.bookmaker}</span>
        <span>Model <b>{Number(row.probability).toFixed(1)}%</b></span>
        <span>Implied <b>{Number(row.implied).toFixed(1)}%</b></span>
        <span>Disagreement <b>{gap.toFixed(1)} pp</b></span>
        <span>EV <b>{Number(row.ev) > 0 ? "+" : ""}{Number(row.ev).toFixed(1)}%</b></span>
      </div>
      <b style={{ color: positive ? "var(--success, #16834a)" : "var(--danger, #b42318)" }}>{positive ? "POSITIVE EXPECTED VALUE" : "NEGATIVE EXPECTED VALUE"}</b>
      <b style={{ color: statusColor }}>ACTUAL: {outcome}{match.actualScore ? " · " + match.actualScore.home + "–" + match.actualScore.away : ""}</b>
    </div>;
  };

  return (
    <section className="card stack" style={{ border: "2px solid var(--teal)", padding: 14 }}>
      <div className="stack" style={{ gap: 4 }}>
        <b>⚽ SPORT · Daily value & disagreement scanner</b>
        <small className="muted">API-Football statistics · 5DollarFootball bookmaker odds · Ghana time</small>
        <small className="muted">Scans are saved by date. Previously scanned dates reopen from the database, including matches that have already kicked off.</small>
      </div>
      <div className="card stack" style={{ padding: 12 }}>
        <b>Choose match date</b>
        <input aria-label="Scan date" type="date" value={scanDate} onChange={e => setScanDate(e.target.value)} disabled={loading || busy} />
        {savedDates.length > 0 && <label className="stack" style={{ gap: 4 }}>
          <small className="muted">Saved scan dates</small>
          <select value={savedDates.includes(scanDate) ? scanDate : ""} onChange={e => e.target.value && setScanDate(e.target.value)}>
            <option value="">Choose a saved date…</option>
            {savedDates.map(date => <option key={date} value={date}>{date}</option>)}
          </select>
        </label>}
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <button className="btn primary" type="button" onClick={() => void loadDate(false)} disabled={loading || busy}>{loading ? "Loading…" : "Load saved date / scan if new"}</button>
          <button className="btn" type="button" onClick={() => void loadDate(true)} disabled={loading || busy}>Rescan date</button>
        </div>
        <b>{scanDate} · Ghana time</b>
        <small className="muted">{ratedMatches.length} saved matches · {scored.length} model selections · {positiveCount} positive-EV selections</small>
        {savedAt && <small className="muted">Last saved: {new Date(savedAt).toLocaleString("en-GB", { timeZone: "Africa/Accra" })} Ghana time · {lastSource === "saved" ? "Loaded from database" : "New scan saved"}</small>}
        {(loading || busy) && <small className="muted">{progress || "Loading saved scans…"}</small>}
        {error && <div className="notice warn">{error}</div>}
        {progress && !busy && <small className="muted">{progress}</small>}
      </div>
      <div className="card stack" style={{ padding: 12 }}>
        <b>Actual performance · saved selections</b>
        <div className="row" style={{ gap: 14, flexWrap: "wrap" }}>
          <b style={{ color: "#16834a" }}>Won {won}</b>
          <b style={{ color: "#b42318" }}>Lost {lost}</b>
          <b>Pending {pending}</b>
          <b>Settled {won + lost}</b>
          <b>Hit rate {won + lost ? (won / (won + lost) * 100).toFixed(1) + "%" : "—"}</b>
        </div>
        <small className="muted">Refresh completed match scores before reviewing the hit rate. Unsettled matches remain pending; unsupported markets show N/A.</small>
        <button className="btn small" type="button" onClick={() => void refreshActualResults()} disabled={loading || busy || !ratedMatches.length}>Refresh actual match results</button>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button className={activeSession === "all" ? "btn primary" : "btn"} type="button" onClick={() => setActiveSession("all")}>All saved matches · {prepared.length}</button>
        <button className={activeSession === "disagreement" ? "btn primary" : "btn"} type="button" onClick={() => setActiveSession("disagreement")}>Disagreement only · {disagreementMatches.length}</button>
        <button className={activeSession === "positive" ? "btn primary" : "btn"} type="button" onClick={() => setActiveSession("positive")}>Positive EV · {positiveCount}</button>
      </div>
      {activeSession === "disagreement" && <div className="stack" style={{ gap: 6 }}>
        <b>Filter disagreement range</b>
        <select value={disagreementBand} onChange={e => setDisagreementBand(e.target.value)}>
          <option value="0">Any disagreement</option>
          <option value="20">20 percentage points and above</option>
          <option value="30">30 percentage points and above</option>
          <option value="40">40 percentage points and above</option>
          <option value="50">50 percentage points and above</option>
        </select>
        <small className="muted">Shows only matches whose strongest model-versus-bookmaker probability gap meets the selected range. One strongest disagreement pick per match by default.</small>
      </div>}
      <label className="row" style={{ gap: 8 }}>
        <input type="checkbox" checked={showAllMarkets} onChange={e => setShowAllMarkets(e.target.checked)} />
        <span>Show all market selections per match (otherwise show the strongest disagreement only)</span>
      </label>
      <div className="stack" style={{ gap: 10 }}>
        <b>{activeSession === "disagreement" ? "Disagreement matches" : activeSession === "positive" ? "Positive expected value matches" : "Saved match records"} · {displayMatches.length}</b>
        {displayMatches.length ? displayMatches.map((match, i) => <article key={match.fixture.id} className="card stack" style={{ padding: 12, gap: 8 }}>
          <div className="row" style={{ alignItems: "center", gap: 8 }}>
            {match.fixture.home.logo && <img src={match.fixture.home.logo} alt="" width={24} height={24} />}
            <b>{match.fixture.home.name} vs {match.fixture.away.name}</b>
            {match.fixture.away.logo && <img src={match.fixture.away.logo} alt="" width={24} height={24} />}
          </div>
          <small className="muted">{match.fixture.competition || match.fixture.league?.name || "Football"} · {new Date(match.fixture.date).toLocaleString("en-GB", { timeZone: "Africa/Accra", dateStyle: "medium", timeStyle: "short" })} Ghana time</small>
          <b>Actual result: {match.actualScore ? match.actualScore.home + "–" + match.actualScore.away : "Not available yet"} · {match.actualStatus || match.fixture.status || "Status unknown"}</b>
          {match.markets.length ? match.markets.map((row: any, k: number) => renderMarket(row, match, k)) : <small className="muted">Scanned and saved · no supported bookmaker/model selection returned for this fixture.</small>}
          {match.diagnostic && <details><summary>Odds-feed diagnostics</summary><small className="muted">{match.diagnostic.fixture}: {match.diagnostic.analysisError || match.diagnostic.oddsError || ((match.diagnostic.markets || []).length ? "Markets: " + match.diagnostic.markets.join(", ") : "No supported bookmaker prices returned")}</small></details>}
        </article>) : <small className="muted">No matches in this filter for the selected saved date.</small>}
      </div>
      <small className="muted">Disagreement is a model-versus-bookmaker probability gap, not a guaranteed chance of winning. Actual results are fetched from API-Football.</small>
    </section>
  );
}
