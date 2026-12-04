/**
 * Independent NBA value/disagreement scanner.
 * Fixtures + recent results/statistics: API-Basketball (API-Sports).
 * Prices: HoopsAPI NBA feed. Up to five bookmaker feeds are compared per fixture.
 */
const API_NINJAS_BASE = "https://api.api-ninjas.com/v1";
const ODDS_BASE = "https://api.the-odds-api.com/v4";
const cache = new Map<string, { until: number; value: any }>();
const ttl = 15 * 60_000;
const seasonFor = (date = new Date()) => date.getUTCMonth() >= 8 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
const clean = (s: string) => String(s || "").toLowerCase().normalize("NFKD")
  .replace(/[\\u0300-\\u036f]/g, "").replace(/\\b(basketball|club|team)\\b/g, " ")
  .replace(/\\blos angeles\\b/g, "la").replace(/\\bnew york\\b/g, "new york").replace(/[^a-z0-9]+/g, " ").trim().replace(/\\s+/g, " ");

async function basketballApi(path: string) {
  const key = process.env.API_NINJAS_KEY;
  if (!key) throw new Error("Add API_NINJAS_KEY to Vercel Production for API Ninjas NBA fixtures and statistics.");
  const hit = cache.get("ninjas:" + path);
  if (hit && hit.until > Date.now()) return hit.value;
  const response = await fetch(API_NINJAS_BASE + path, {
    headers: { "X-Api-Key": key, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(12_000)
  });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(data)) {
    const detail = data?.error || data?.message || response.statusText;
    throw new Error("API Ninjas NBA (" + response.status + "): " + String(detail).slice(0, 220));
  }
  cache.set("ninjas:" + path, { until: Date.now() + ttl, value: data });
  return data;
}
function easternDate(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value || "";
  return get("year") + "-" + get("month") + "-" + get("day");
}
function apiNinjasFixture(game: any) {
  const home = game?.home_team || {}, away = game?.away_team || {};
  const kickoff = String(game?.start_time || "");
  return {
    id: String(game?.game_id || ""),
    teams: {
      home: { id: String(home.abbreviation || home.team_id || home.name || ""), name: String(home.name || "") },
      away: { id: String(away.abbreviation || away.team_id || away.name || ""), name: String(away.name || "") }
    },
    date: { start: kickoff },
    status: { short: String(game?.status || "").toLowerCase() === "scheduled" ? "NS" : String(game?.status || "").toUpperCase() },
    scores: {
      home: { total: Number(game?.home_score) },
      away: { total: Number(game?.away_score) }
    }
  };
}
async function oddsApi() {
  const key = process.env.HOOPS_API_KEY;
  if (!key) throw new Error("Add HOOPS_API_KEY to Vercel Production for HoopsAPI NBA odds.");
  const hit = cache.get("nba-hoops-odds");
  if (hit && hit.until > Date.now()) return hit.value;
  const response = await fetch("https://hoopsapi.com/api/v1/games?competition=NBA", {
    headers: { Authorization: "Bearer " + key, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(12_000)
  });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error("HoopsAPI (" + response.status + "): " + String(data?.message || data?.error || response.statusText).slice(0, 180));
  }
  if (!Array.isArray(data?.games)) {
    throw new Error("HoopsAPI returned an unexpected response. Expected a games array from /api/v1/games?competition=NBA.");
  }
  // HoopsAPI documents periods.ft with moneyline, spread and total markets.
  // Normalize those into the scanner's shared market representation.
  const events = data.games.map((game: any) => {
    const fullGame = game?.periods?.ft || game?.providers || {};
    const bookmakers = Object.entries(fullGame).map(([key, markets]: [string, any]) => {
      const outcomes: any[] = [];
      const moneyline = markets?.moneyline;
      if (moneyline && Number(moneyline.home) > 1 && Number(moneyline.away) > 1) {
        outcomes.push({ name: game.home, price: Number(moneyline.home) });
        outcomes.push({ name: game.away, price: Number(moneyline.away) });
      }
      const spread = markets?.spread || markets?.handicap;
      if (spread && Number.isFinite(Number(spread.line)) && Number(spread.home) > 1 && Number(spread.away) > 1) {
        outcomes.push({ name: game.home, price: Number(spread.home), point: Number(spread.line) });
        outcomes.push({ name: game.away, price: Number(spread.away), point: -Number(spread.line) });
      }
      const total = markets?.total || markets?.over_under;
      if (total && Number.isFinite(Number(total.line)) && Number(total.over) > 1 && Number(total.under) > 1) {
        outcomes.push({ name: "Over", price: Number(total.over), point: Number(total.line) });
        outcomes.push({ name: "Under", price: Number(total.under), point: Number(total.line) });
      }
      const marketList = [];
      if (moneyline) marketList.push({ key: "h2h", outcomes: outcomes.filter((o: any) => o.name === game.home || o.name === game.away) });
      if (spread) marketList.push({ key: "spreads", outcomes: outcomes.filter((o: any) => Number.isFinite(o.point) && (o.name === game.home || o.name === game.away)) });
      if (total) marketList.push({ key: "totals", outcomes: outcomes.filter((o: any) => o.name === "Over" || o.name === "Under") });
      return { key, title: key, markets: marketList };
    }).filter((book: any) => book.markets.length);
    return {
      id: String(game.game_id ?? game.id ?? ""),
      home_team: game.home,
      away_team: game.away,
      commence_time: game.start_time,
      bookmakers
    };
  });
  const result = { events, provider: "HoopsAPI", count: data?.count ?? events.length };
  cache.set("nba-hoops-odds", { until: Date.now() + 10 * 60_000, value: result });
  return result;
}
function normalCdf(z: number) {
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.sqrt(2);
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return Math.max(0.001, Math.min(0.999, 0.5 * (1 + sign * erf)));
}
function gamePoints(game: any, teamId: number) {
  const homeId = Number(game?.teams?.home?.id), awayId = Number(game?.teams?.away?.id);
  const home = Number(game?.scores?.home?.total), away = Number(game?.scores?.away?.total);
  if (!Number.isFinite(home) || !Number.isFinite(away)) return null;
  if (homeId === teamId) return { scored: home, allowed: away };
  if (awayId === teamId) return { scored: away, allowed: home };
  return null;
}
async function recentTeamGames(teamId: string, season: number) {
  const data = await basketballApi("/basketballgames?league=nba&team=" + encodeURIComponent(teamId) + "&season=" + season + "&status=final");
  return data.filter((g: any) => String(g?.status || "").toLowerCase() === "final")
    .map((g: any) => {
      const homeId = String(g?.home_team?.abbreviation || g?.home_team?.team_id || "");
      const awayId = String(g?.away_team?.abbreviation || g?.away_team?.team_id || "");
      const home = Number(g?.home_score), away = Number(g?.away_score);
      if (!Number.isFinite(home) || !Number.isFinite(away)) return null;
      if (homeId.toLowerCase() === String(teamId).toLowerCase()) return { scored: home, allowed: away, date: String(g?.start_time || "") };
      if (awayId.toLowerCase() === String(teamId).toLowerCase()) return { scored: away, allowed: home, date: String(g?.start_time || "") };
      return null;
    }).filter(Boolean).sort((a: any,b: any)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,5) as {scored:number;allowed:number;date:string}[];
}
function average(values: number[]) { return values.length ? values.reduce((a,b)=>a+b,0)/values.length : 0; }
async function modelFixture(fixture: any, season: number) {
  const homeId = String(fixture?.teams?.home?.id || ""), awayId = String(fixture?.teams?.away?.id || "");
  if (!homeId || !awayId) throw new Error("Fixture is missing team IDs.");
  const [homeGames, awayGames] = await Promise.all([recentTeamGames(homeId, season), recentTeamGames(awayId, season)]);
  if (homeGames.length < 3 || awayGames.length < 3) throw new Error("Not enough recent completed games to rate both teams (need at least 3 each).");
  const homePF = average(homeGames.map(x=>x.scored)), homePA = average(homeGames.map(x=>x.allowed));
  const awayPF = average(awayGames.map(x=>x.scored)), awayPA = average(awayGames.map(x=>x.allowed));
  const expectedHome = (homePF + awayPA) / 2 + 2.2;
  const expectedAway = (awayPF + homePA) / 2;
  const margin = expectedHome - expectedAway, total = expectedHome + expectedAway;
  return {
    expectedHome: +expectedHome.toFixed(1), expectedAway: +expectedAway.toFixed(1),
    expectedMargin: +margin.toFixed(1), expectedTotal: +total.toFixed(1),
    homeWin: normalCdf(margin / 13.5) * 100,
    awayWin: (1 - normalCdf(margin / 13.5)) * 100,
    homeGames: homeGames.length, awayGames: awayGames.length,
    homeForm: homeGames.map(x=>x.scored+"-"+x.allowed),
    awayForm: awayGames.map(x=>x.scored+"-"+x.allowed)
  };
}
function fixtureMatch(event: any, fixture: any) {
  return clean(event.home_team) === clean(fixture.teams.home.name) &&
    clean(event.away_team) === clean(fixture.teams.away.name);
}
function impliedProbability(price: number) { return 100 / price; }

export async function getBasketballStatus() {
  return {
    basketballKeyConfigured: !!process.env.API_NINJAS_KEY,
    oddsKeyConfigured: !!process.env.HOOPS_API_KEY,
    fixtureProvider: "API Ninjas · NBA",
    statisticsProvider: "API Ninjas · recent completed NBA games",
    oddsProvider: "HoopsAPI · NBA",
    sportKey: "basketball_nba"
  };
}

export async function scanBasketball() {
  const season = seasonFor();
  const now = new Date();
  const fixtures: any[] = [];
  const errors: string[] = [];
  // API Ninjas uses US Eastern calendar dates for NBA games. Query the next seven
  // dates separately so the free current-season schedule does not depend on old seasons.
  try {
    const dateRequests: string[] = [];
    for (let offset = 0; offset < 7; offset++) {
      const date = new Date(now.getTime() + offset * 24 * 60 * 60_000);
      const dateKey = easternDate(date);
      if (!dateRequests.includes(dateKey)) dateRequests.push(dateKey);
    }
    const daily = await Promise.all(dateRequests.map(date =>
      basketballApi("/basketballgames?league=nba&date=" + date)
    ));
    for (const games of daily) {
      for (const game of games) {
        if (String(game?.status || "").toLowerCase() !== "scheduled") continue;
        if (!game?.home_team?.name || !game?.away_team?.name) continue;
        const fixture = apiNinjasFixture(game);
        const kickoff = Date.parse(fixture.date.start);
        if (Number.isFinite(kickoff) && kickoff > now.getTime()) fixtures.push(fixture);
      }
    }
    const unique = new Map<string, any>();
    for (const fixture of fixtures) unique.set(fixture.id || [fixture.teams.home.id,fixture.teams.away.id,fixture.date.start].join("|"), fixture);
    fixtures.splice(0, fixtures.length, ...[...unique.values()].sort((a,b)=>Date.parse(a.date.start)-Date.parse(b.date.start)));
  } catch (error) {
    errors.push("Fixtures: " + (error instanceof Error ? error.message : String(error)));
  }
  let odds: any = { events: [], provider: "HoopsAPI", count: 0 };
  let oddsFailure = "";
  try {
    odds = await oddsApi();
  } catch (error) {
    oddsFailure = error instanceof Error ? error.message : String(error);
    errors.push("Odds: " + oddsFailure);
  }
  const events = (Array.isArray(odds?.events) ? odds.events : []).filter((e: any) => Date.parse(e.commence_time) > now.getTime());
  const rows: any[] = [], diagnostics: any[] = [];
  const used = new Set<string>();
  for (const fixture of fixtures) {
    const home = String(fixture.teams.home.name), away = String(fixture.teams.away.name);
    const date = String(fixture.date?.start || fixture.date || "");
    const diagnostic: any = { fixture: home + " vs " + away, date, statsError: null, oddsMatched: false, bookmakers: [] };
    try {
      const event = events.find((e: any) => fixtureMatch(e, fixture));
      if (!event) {
        diagnostic.oddsError = oddsFailure || "No exact matching NBA event returned by HoopsAPI.";
        diagnostics.push(diagnostic);
        continue;
      }
      diagnostic.oddsMatched = true;
      // Only spend API-Sports calls on fixtures that have a usable odds event.
      const model = await modelFixture(fixture, season);
      // Cap to five distinct bookmaker sources to keep the comparison consistent.
      const books = (Array.isArray(event.bookmakers) ? event.bookmakers : []).slice(0, 5);
      diagnostic.bookmakers = books.map((b: any)=>b.title || b.key);
      const candidates: any[] = [];
      for (const book of books) {
        for (const market of book.markets || []) {
          // Basketball board is moneyline/straight-win only; suppress totals and spreads.
          if (market.key !== "h2h") continue;
          const outcomes = (market.outcomes || []).filter((o: any)=>Number.isFinite(Number(o.price)) && Number(o.price)>1);
          if (outcomes.length < 2) continue;
          const overround = outcomes.reduce((sum: number,o: any)=>sum+100/Number(o.price),0);
          for (const outcome of outcomes) {
            const price = Number(outcome.price);
            let probability: number | null = null, selection = String(outcome.name || ""), line: number | null = null;
            if (market.key === "h2h") {
              if (clean(selection) === clean(home)) probability = model.homeWin;
              else if (clean(selection) === clean(away)) probability = model.awayWin;
            } else if (market.key === "spreads") {
              line = Number(outcome.point);
              if (!Number.isFinite(line)) continue;
              const isHome = clean(selection) === clean(home);
              const isAway = clean(selection) === clean(away);
              if (!isHome && !isAway) continue;
              probability = isHome
                ? normalCdf((model.expectedMargin + line) / 13.5) * 100
                : normalCdf((-model.expectedMargin + line) / 13.5) * 100;
              selection = selection + " " + (line > 0 ? "+" : "") + line;
            } else if (market.key === "totals") {
              line = Number(outcome.point);
              if (!Number.isFinite(line)) continue;
              if (/^over$/i.test(selection)) probability = normalCdf((model.expectedTotal-line)/22)*100;
              else if (/^under$/i.test(selection)) probability = (1-normalCdf((model.expectedTotal-line)/22))*100;
              selection = selection + " " + line;
            }
            if (probability == null) continue;
            const noVig = (100 / price) / overround * 100;
            const gap = Math.abs(probability - noVig);
            // Pair every NBA selection with its opposing outcome so the board
            // displays both the model's pick and the counter-bet, like SPORT.
            let counterOutcome: any = null;
            if (market.key === "h2h") {
              counterOutcome = outcomes.find((o: any) => clean(String(o.name || "")) !== clean(selection));
            } else if (market.key === "spreads") {
              counterOutcome = outcomes.find((o: any) =>
                clean(String(o.name || "")) !== clean(selection.replace(/\\s[+-]?\\d+(?:\\.\\d+)?$/, "")) &&
                Math.abs(Number(o.point) + Number(outcome.point)) < 0.001
              );
            } else if (market.key === "totals") {
              counterOutcome = outcomes.find((o: any) =>
                /^over$/i.test(selection) ? /^under$/i.test(String(o.name || "")) : /^over$/i.test(String(o.name || ""))
              );
            }
            const counterProbability = Math.max(0, Math.min(100, 100 - probability));
            candidates.push({
              fixtureId: String(fixture.id), date, home, away, selection, market: market.key,
              bookmaker: String(book.title || book.key || "Bookmaker"), odds: price,
              modelProbability: +probability.toFixed(1), bookmakerProbability: +noVig.toFixed(1),
              disagreement: +gap.toFixed(1),
              counterSelection: counterOutcome ? (market.key === "spreads"
                ? String(counterOutcome.name) + " " + (Number(counterOutcome.point) > 0 ? "+" : "") + Number(counterOutcome.point)
                : market.key === "totals" ? String(counterOutcome.name) + " " + Number(counterOutcome.point) : String(counterOutcome.name)) : null,
              counterOdds: counterOutcome ? Number(counterOutcome.price) : null,
              counterModelProbability: +counterProbability.toFixed(1),
              counterBookmakerProbability: counterOutcome ? +(((100 / Number(counterOutcome.price)) / overround) * 100).toFixed(1) : null,
              expectedHome: model.expectedHome, expectedAway: model.expectedAway,
              expectedTotal: model.expectedTotal, homeForm: model.homeForm, awayForm: model.awayForm,
              bookmakersCompared: books.length
            });
          }
        }
      }
      candidates.sort((a,b)=>b.disagreement-a.disagreement);
      const best = candidates[0];
      if (best && best.disagreement > 50 && !used.has(String(fixture.id))) {
        used.add(String(fixture.id));
        rows.push({ ...best, id: String(fixture.id) });
      }
      diagnostic.stats = "Recent 5-game points scored/allowed model";
      diagnostic.bestDisagreement = best?.disagreement ?? null;
      diagnostic.qualifies = !!best && best.disagreement > 50;
      diagnostics.push(diagnostic);
    } catch (error) {
      diagnostic.statsError = error instanceof Error ? error.message : String(error);
      diagnostics.push(diagnostic);
    }
  }
  rows.sort((a,b)=>b.disagreement-a.disagreement);
  return {
    rows, diagnostics, fixtures: [
      ...fixtures.filter((fixture: any) => !diagnostics.some((item: any) => item.fixture === String(fixture.teams.home.name) + " vs " + String(fixture.teams.away.name))).map((fixture: any) => ({
        fixture: String(fixture.teams.home.name) + " vs " + String(fixture.teams.away.name),
        date: String(fixture.date?.start || fixture.date || ""),
        oddsMatched: false, bookmakers: [], reason: oddsFailure || "Fixture loaded; odds matching not yet completed"
      })),
      ...diagnostics.map((item: any) => ({ fixture: item.fixture, date: item.date, oddsMatched: item.oddsMatched, bookmakers: item.bookmakers, reason: item.statsError || item.oddsError || (item.qualifies ? "Above 50% pick found" : "No pick exceeded 50% disagreement") }))
    ].sort((a: any, b: any) => Date.parse(a.date) - Date.parse(b.date)),
    fixturesFound: fixtures.length, oddsEvents: events.length,
    season, errors, providers: { fixtures: "API Ninjas · NBA", statistics: "API Ninjas · recent 5 completed games · points for/against", odds: "HoopsAPI · up to five bookmakers" }
  };
}
