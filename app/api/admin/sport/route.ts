import { json } from "@/lib/ai";
import { getFiveDollarFootballMatchOdds, getFiveDollarFootballStatus } from "@/lib/fivedollarfootball";
import { adminState } from "@/lib/admin";
import { analyse, leagueCatalogue, leagueUpcomingFixtures, history, matchesOnDate, saveOdds, savePrediction, searchTeams, setResult, sportReady, teamFixtureChoices } from "@/lib/sport";
import { supabaseService } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;



/** Sport board (owner only). POST { action: "ready" | "search" | "analyse" | "history" | "result" }. */
export async function POST(req: Request) {
  if (!(await adminState()).owner) return json({ error: "Not found." }, 404);
  const b = await req.json().catch(() => ({}));
  try {
    switch (b.action) {
      case "ready": return json({ ready: sportReady(), provider: "API-Football" });
      case "oddsStatus": return json({ ...await getFiveDollarFootballStatus(), fixtureProvider: "API-Football", statisticsProvider: "API-Football", oddsProvider: "5DollarFootballAPI" });
      case "search": return json({ teams: await searchTeams(String(b.q || "")) });
      case "todayMatches": { const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Accra", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); const matches = await matchesOnDate(today); return json({ matches: Array.isArray(matches) ? matches : [], fixtureProvider: "API-Football" }); }
      case "leagues": return json({ leagues: await leagueCatalogue(), provider: "API-Football" });
      case "dailyFixtures": {
        const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Accra", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
        const requested = String(b.date || today).trim();
        const matches = await matchesOnDate(requested);
        return json({ date: requested, today, matches, fixtureProvider: "API-Football", statisticsProvider: "API-Football", oddsProvider: "5DollarFootballAPI" });
      }
      case "leagueFixtures": {
        const result = await leagueUpcomingFixtures(Number(b.leagueId), Number(b.season));
        return json(result);
      }
      case "valueScan": {
        const fixtures = Array.isArray(b.fixtures) ? b.fixtures.slice(0, 20) : [];
        const rows: any[] = [];
        const scanDiagnostics: any[] = [];
        const now = Date.now();
        const seenFixtures = new Set<string>();
        for (const f of fixtures) {
          const kickoff = Date.parse(String(f?.date || ""));
          const status = String(f?.status || "").toUpperCase();
          const fixtureKey = String(f?.id || [f?.home?.name, f?.away?.name, f?.date].join("|"));
          if (!Number.isFinite(kickoff) || kickoff < now || (status && !["SCHEDULED", "TIMED", "NS", "TBD", "NOT STARTED", "TIME TO BE DEFINED", "SCHEDULED"].includes(status)) || seenFixtures.has(fixtureKey)) continue;
          seenFixtures.add(fixtureKey);
          const homeId = Number(f?.home?.id), awayId = Number(f?.away?.id);
          const home = String(f?.home?.name || ""), away = String(f?.away?.name || "");
          if (!homeId || !awayId || homeId === awayId || !home || !away || !f?.date) continue;
          // Keep the odds feed independent from team-history coverage. A missing
          // stats sample must not hide genuine bookmaker prices for this fixture.
          const [analysisResult, oddsResult] = await Promise.allSettled([
            analyse(homeId, awayId),
            getFiveDollarFootballMatchOdds(home, away, String(f.date))
          ]);
          const analysis = analysisResult.status === "fulfilled" ? analysisResult.value : null;
          const odds = oddsResult.status === "fulfilled" ? oddsResult.value : null;
          const diagnostic: any = {
            fixture: home + " vs " + away,
            oddsEvents: odds?.diagnostics?.eventsReturned ?? odds?.count ?? 0,
            eventsReturned: odds?.diagnostics?.eventsReturned ?? odds?.count ?? 0,
            matchedEvents: (odds?.matched || []).length,
            matched: (odds?.matched || []).length,
            bookmakers: odds?.availableBookmakers || [],
            markets: [...new Set((odds?.matched || []).flatMap((e: any) => (e.bookmakers || []).flatMap((bk: any) => (bk.markets || []).map((m: any) => m.key))))],
            providers: odds?.diagnostics?.providers || null,
            analysisError: analysisResult.status === "rejected" ? (analysisResult.reason instanceof Error ? analysisResult.reason.message : String(analysisResult.reason)) : null,
            oddsError: oddsResult.status === "rejected" ? (oddsResult.reason instanceof Error ? oddsResult.reason.message : String(oddsResult.reason)) : null,
            oddsProvider: "5DollarFootballAPI"
          };
          if (!odds) {
            scanDiagnostics.push(diagnostic);
            continue;
          }
          if (!odds.matched?.length) {
            diagnostic.feedExamples = (odds.diagnostics?.sampleEvents || []).slice(0, 4).map((e: any) => String(e.home || "") + " vs " + String(e.away || ""));
          }
          const norm = (v: string) => v.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9.]+/g, " ").trim().replace(/\s+/g, " ");
          const modelMarkets = Array.isArray(analysis?.model?.markets) ? analysis.model.markets : [];
          const mapped: any[] = [];
          for (const event of odds.matched || []) for (const book of event.bookmakers || []) {
            if (/exchange/i.test(String(book.title || book.key || ""))) continue;
            for (const market of book.markets || []) {
              if (!market.key || !Array.isArray(market.outcomes)) continue;
              const valid = market.outcomes.filter((o: any) => Number(o.price) > 1 && Number.isFinite(Number(o.price)));
              if (valid.length < 2) continue;
              const overround = valid.reduce((sum: number, o: any) => sum + 100 / Number(o.price), 0);
              for (const outcome of valid) {
                const label = String(outcome.name || "");
                let modelName = "";
                if (market.key === "h2h") {
                  if (["1", "home", "home win"].includes(norm(label)) || norm(label) === norm(home)) modelName = "Home win (1)";
                  else if (["2", "away", "away win"].includes(norm(label)) || norm(label) === norm(away)) modelName = "Away win (2)";
                  else if (["x", "draw", "the draw", "tie"].includes(norm(label))) modelName = "Draw (X)";
                } else if (market.key === "totals") {
                  const m = label.match(/^(over|under)\s+(\d+(?:\.\d+)?)$/i);
                  if (m) modelName = (m[1].toLowerCase() === "over" ? "Over " : "Under ") + m[2] + " goals";
                } else if (market.key === "asian_handicap") {
                  const m = label.match(/^(home|away)\s+([+-]\d+(?:\.5)?)$/i);
                  if (m) {
                    const side = m[1].toLowerCase() === "home" ? "Home" : "Away";
                    const handicap = Number(m[2]);
                    if (Math.abs(handicap % 1) === 0.5) {
                      modelName = handicap < 0
                        ? side + " " + handicap + " handicap (win by " + (Math.abs(handicap) + 0.5) + "+)"
                        : side + " +" + handicap + " handicap (lose by " + (handicap - 0.5) + " at most)";
                    }
                  }
                } else if (market.key === "btts") {
                  if (norm(label) === "yes") modelName = "Both teams score: Yes";
                  else if (norm(label) === "no") modelName = "Both teams score: No";
                } else {
                  // Only evaluate markets with an explicit SPORT model mapping.
                  // Never treat an unknown bookmaker market as a supported value bet.
                  continue;
                }
                let modelPick = modelMarkets.find((x: any) => norm(String(x.name)) === norm(modelName));
                const price = Number(outcome.price);
                const implied = 100 / price;
                const noVig = implied / overround * 100;
                const marketTitle = market.title || (market.key === "h2h" ? "Straight win" : market.key === "totals" ? "Goals · Over/Under" : market.key === "asian_handicap" ? "Asian handicap" : String(market.key).replace(/[_-]+/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase()));
                if (!modelPick || !(Number(modelPick.p) > 0)) {
                  mapped.push({ key: String(f.id)+market.key+label+String(book.key), fixtureId: Number(f.id), date: f.date, home, away, selection: label, market: marketTitle, probability: null, fairOdds: null, odds: price, bookmaker: book.title || book.key || "Bookmaker", implied, noVig, edge: null, ev: null, value: false, modelSupported: false });
                  continue;
                }
                const probability = Number(modelPick.p);
                const fairOdds = 100 / probability;
                const ev = (probability / 100) * price * 100 - 100;
                const edge = probability - noVig;
                // Use SPORT's own analysis model probabilities to calculate the
                // opposite selection; do not alter the SPORT stats or odds feeds.
                let counterName = "";
                if (market.key === "h2h") {
                  if (modelName === "Home win (1)") counterName = "Away win (2)";
                  else if (modelName === "Away win (2)") counterName = "Home win (1)";
                  else if (modelName === "Draw (X)") {
                    const alternatives = modelMarkets.filter((x: any) =>
                      ["Home win (1)", "Away win (2)"].includes(String(x.name)) && Number(x.p) > 0
                    ).sort((x: any, y: any) => Number(y.p) - Number(x.p));
                    if (alternatives[0]) counterName = String(alternatives[0].name);
                  }
                } else if (market.key === "totals") {
                  const totalMatch = modelName.match(/^(Over|Under) (\\d+(?:\\.\\d+)?) goals$/i);
                  if (totalMatch) counterName = (totalMatch[1].toLowerCase() === "over" ? "Under " : "Over ") + totalMatch[2] + " goals";
                } else if (market.key === "asian_handicap") {
                  const handicapMatch = modelName.match(/^(Home|Away) ([+-]\\d+(?:\\.5)?) handicap/);
                  if (handicapMatch) {
                    const side = handicapMatch[1] === "Home" ? "Away" : "Home";
                    const line = -Number(handicapMatch[2]);
                    const exactCounter = modelMarkets.find((x: any) =>
                      norm(String(x.name)).startsWith(norm(side + " " + (line > 0 ? "+" : "") + line + " handicap"))
                    );
                    if (exactCounter) counterName = String(exactCounter.name);
                  }
                }
                const counterPick = counterName
                  ? modelMarkets.find((x: any) => norm(String(x.name)) === norm(counterName))
                  : null;
                const counterMarketAnalysis = {
                  direction: price > fairOdds ? "bookmaker_longer" : price < fairOdds ? "bookmaker_shorter" : "aligned",
                  gapPoints: Math.abs(probability - implied),
                  autistikProbability: probability,
                  bookmakerImpliedProbability: implied,
                  counterSelection: counterName || null,
                  counterProbability: counterPick ? Number(counterPick.p) : null,
                  counterFairOdds: counterPick && Number(counterPick.p) > 0 ? +(100 / Number(counterPick.p)).toFixed(2) : null
                };
                mapped.push({ key: String(f.id)+market.key+label+String(book.key), fixtureId: Number(f.id), date: f.date, home, away, selection: label, market: marketTitle, probability, fairOdds, odds: price, bookmaker: book.title || book.key || "Bookmaker", implied, noVig, edge, ev, value: ev > 0, modelSupported: true, counterMarketAnalysis });
              }
            }
          }
          const bestBySelection = new Map<string, any>();
          for (const row of mapped) {
            const k = row.market+"|"+row.selection;
            const old = bestBySelection.get(k);
            if (!old || row.odds > old.odds) bestBySelection.set(k,row);
          }
          rows.push(...bestBySelection.values());
          scanDiagnostics.push(diagnostic);
        }
        return json({ rows, diagnostics: scanDiagnostics, providers: { fixtures: "API-Football", statistics: "API-Football", odds: "5DollarFootballAPI" } });
      }
      case "saveValueScan": {
        const date = String(b.date || "");
        if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)) return json({ error: "Choose a valid Ghana-time scan date." }, 400);
        const fixtures = Array.isArray(b.fixtures) ? b.fixtures : [];
        const results = Array.isArray(b.results) ? b.results : [];
        const diagnostics = Array.isArray(b.diagnostics) ? b.diagnostics : [];
        if (!fixtures.length) return json({ error: "There are no fixtures to save for this scan." }, 400);
        const rows = fixtures.filter((f: any) => Number(f?.id) > 0).map((fixture: any) => ({
          scan_date: date,
          fixture_id: Number(fixture.id),
          kickoff: fixture.date || null,
          fixture,
          results: results.filter((row: any) => Number(row.fixtureId || row.fixture_id || row.id) === Number(fixture.id) || (String(row.home || "").toLowerCase() === String(fixture.home?.name || "").toLowerCase() && String(row.away || "").toLowerCase() === String(fixture.away?.name || "").toLowerCase())),
          diagnostics: diagnostics.filter((d: any) => String(d.fixture || "").toLowerCase() === (String(fixture.home?.name || "") + " vs " + String(fixture.away?.name || "")).toLowerCase()),
          scanned_at: new Date().toISOString(),
          provider: { fixtures: "API-Football", statistics: "API-Football", odds: "5DollarFootballAPI" }
        }));
        const { error } = await supabaseService().from("sport_value_scans").upsert(rows, { onConflict: "scan_date,fixture_id" });
        if (error) throw new Error("Scan completed but could not be saved: " + error.message);
        return json({ ok: true, saved: rows.length, date });
      }
      case "savedValueScan": {
        const date = String(b.date || "");
        if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)) return json({ error: "Choose a valid scan date." }, 400);
        const { data, error } = await supabaseService().from("sport_value_scans").select("fixture_id,kickoff,fixture,results,diagnostics,scanned_at,actual_score,actual_status").eq("scan_date", date).order("kickoff", { ascending: true });
        if (error) throw new Error("Could not load saved SPORT scans: " + error.message);
        return json({ date, rows: data || [], saved: (data || []).length, source: "saved" });
      }
      case "valueScanDates": {
        const { data, error } = await supabaseService().from("sport_value_scans").select("scan_date,scanned_at").order("scan_date", { ascending: false }).limit(500);
        if (error) throw new Error("Could not load SPORT scan history: " + error.message);
        const unique = new Map<string, any>();
        for (const row of data || []) if (!unique.has(row.scan_date)) unique.set(row.scan_date, row);
        return json({ dates: [...unique.values()] });
      }
      case "refreshValueResults": {
        const date = String(b.date || "");
        if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)) return json({ error: "Choose a valid scan date." }, 400);
        const matches = await matchesOnDate(date);
        let updated = 0;
        for (const match of matches) {
          const status = String(match.status || "");
          const finished = /\\b(finished|full.?time|after extra time|penalties|ft|aet|pen)\\b/i.test(status);
          const { error } = await supabaseService().from("sport_value_scans").update({
            actual_score: match.score || null,
            actual_status: status,
            result_checked_at: new Date().toISOString()
          }).eq("scan_date", date).eq("fixture_id", Number(match.id));
          if (!error) updated++;
        }
        return json({ ok: true, updated, fixtures: matches.length, date });
      }
      case "dateMatches": return json({ matches: await matchesOnDate(String(b.date || "")), fixtureProvider: "API-Football" });
      case "teamFixtures": {
        const teamId = Number(b.teamId);
        if (!Number.isInteger(teamId) || teamId <= 0) return json({ error: "Choose a valid team." }, 400);
        return json({ fixtures: await teamFixtureChoices(teamId) });
      }
      case "odds": {
        const home = String(b.homeName || "").trim(), away = String(b.awayName || "").trim();
        if (!home || !away || home.length > 100 || away.length > 100) return json({ error: "Choose both teams first." }, 400);
        return json(await getFiveDollarFootballMatchOdds(home, away, typeof b.matchDate === "string" ? b.matchDate : new Date().toISOString()));
      }
      case "analyse": {
        const h = Number(b.home), a = Number(b.away);
        if (!h || !a || h === a) return json({ error: "Pick two different teams." }, 400);
        const r = await analyse(h, a);
        const m = r.model;
        const pick = m.home >= m.away && m.home >= m.draw ? "Home" : m.away >= m.draw ? "Away" : "Draw";
        const predictionId = await savePrediction({ home: String(b.homeName || h), away: String(b.awayName || a), league: r.leagues.home.name, kickoff: r.actual?.date || (b.matchDate ? new Date(b.matchDate + "T12:00:00Z").toISOString() : null), xg_home: m.xg.home, xg_away: m.xg.away, p_home: m.home, p_draw: m.draw, p_away: m.away, p_btts: m.btts, p_o25: m.over["2.5"], pick, note: JSON.stringify({ matchDate: b.matchDate || null, historical: r.historical, actual: r.actual }) }).catch(() => null);
        return json({ ...r, predictionId });
      }
      case "saveOdds": await saveOdds(Number(b.predictionId), b.selections, b.highestChance); return json({ ok: true });
      case "history": return json({ rows: await history() });
      case "result": await setResult(Number(b.id), String(b.result || "")); return json({ ok: true });
    }
    return json({ error: "Unknown." }, 400);
  } catch (e) {
    return json({ error: (e as Error).message.slice(0, 300) }, 502);
  }
}
