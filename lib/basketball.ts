/**
 * Independent NBA value/disagreement scanner.
 * Fixtures + recent results/statistics: API-Basketball (API-Sports).
 * Prices: HoopsAPI NBA feed. Up to five bookmaker feeds are compared per fixture.
 */
const API_BASE = "https://v1.basketball.api-sports.io";
const ODDS_BASE = "https://api.the-odds-api.com/v4";
const cache = new Map<string, { until: number; value: any }>();
const ttl = 15 * 60_000;
const seasonFor = (date = new Date()) => {
  const year = date.getUTCFullYear();
  return date.getUTCMonth() >= 8 ? year + "-" + (year + 1) : (year - 1) + "-" + year;
};
const clean = (s: string) => String(s || "").toLowerCase().normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "").replace(/\b(basketball|club|team)\b/g, " ")
  .replace(/\blos angeles\b/g, "la").replace(/\bnew york\b/g, "new york").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");

async function basketballApi(path: string) {
  const key = process.env.API_BASKETBALL_KEY || process.env.APIFOOTBALL_KEY;
  if (!key) throw new Error("Add API_BASKETBALL_KEY to Vercel Production (API-Basketball / API-Sports).");
  const hit = cache.get("basketball:" + path);
  if (hit && hit.until > Date.now()) return hit.value;
  const response = await fetch(API_BASE + path, {
    headers: { "x-apisports-key": key, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(12_000)
  });
  const data: any = await response.json().catch(() => ({}));
  const apiErrors = data?.errors;
  const hasApiErrors = Array.isArray(apiErrors) ? apiErrors.length > 0
    : apiErrors && typeof apiErrors === "object" ? Object.keys(apiErrors).length > 0
    : typeof apiErrors === "string" ? apiErrors.trim().length > 0 : false;
  if (!response.ok || hasApiErrors) {
    const detail = hasApiErrors ? JSON.stringify(apiErrors) : data?.message || response.statusText;
    throw new Error("API-Basketball (" + response.status + "): " + String(detail).slice(0, 220));
  }
  cache.set("basketball:" + path, { until: Date.now() + ttl, value: data });
  return data;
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
async function recentTeamGames(teamId: number, season: string) {
  const data = await basketballApi("/games?team=" + teamId + "&season=" + encodeURIComponent(season) + "&last=5");
  return (Array.isArray(data?.response) ? data.response : [])
    .filter((g: any) => ["FT", "AOT"].includes(String(g?.status?.short || "").toUpperCase()))
    .map((g: any) => gamePoints(g, teamId)).filter(Boolean).slice(0, 5) as {scored:number;allowed:number}[];
}
function average(values: number[]) { return values.length ? values.reduce((a,b)=>a+b,0)/values.length : 0; }
async function modelFixture(fixture: any, season: string) {
  const homeId = Number(fixture?.teams?.home?.id), awayId = Number(fixture?.teams?.away?.id);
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
    basketballKeyConfigured: !!(process.env.API_BASKETBALL_KEY || process.env.APIFOOTBALL_KEY),
    oddsKeyConfigured: !!process.env.HOOPS_API_KEY,
    fixtureProvider: "API-Basketball (API-Sports)",
    statisticsProvider: "API-Basketball recent game results",
    oddsProvider: "HoopsAPI · NBA",
    sportKey: "basketball_nba"
  };
}

export async function scanBasketball() {
  const season = seasonFor();
  const now = new Date();
  const windowEnd = now.getTime() + 7 * 24 * 60 * 60_000;
  const fixtures: any[] = [];
  const errors: string[] = [];
  // One season-level request is cheaper and more reliable than seven date calls.
  // Filter the returned NBA season schedule locally to the next seven days.
  try {
    const data = await basketballApi("/games?league=12&season=" + encodeURIComponent(season) + "&timezone=Africa%2FAccra");
    for (const game of Array.isArray(data?.response) ? data.response : []) {
      const status = String(game?.status?.short || "").toUpperCase();
      const kickoff = Date.parse(String(game?.date?.start || game?.date || ""));
      if (!Number.isFinite(kickoff) || kickoff <= now.getTime() || kickoff > windowEnd) continue;
      if (!["NS", "TBD", ""].includes(status)) continue;
      if (!game?.teams?.home?.name || !game?.teams?.away?.name) continue;
      fixtures.push(game);
    }
    fixtures.sort((a, b) => Date.parse(String(a.date?.start || a.date)) - Date.parse(String(b.date?.start || b.date)));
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
            candidates.push({
              fixtureId: String(fixture.id), date, home, away, selection, market: market.key,
              bookmaker: String(book.title || book.key || "Bookmaker"), odds: price,
              modelProbability: +probability.toFixed(1), bookmakerProbability: +noVig.toFixed(1),
              disagreement: +gap.toFixed(1), expectedHome: model.expectedHome, expectedAway: model.expectedAway,
              expectedTotal: model.expectedTotal, homeForm: model.homeForm, awayForm: model.awayForm,
              bookmakersCompared: books.length
            });
          }
        }
      }
      candidates.sort((a,b)=>b.disagreement-a.disagreement);
      const best = candidates[0];
      if (best && best.disagreement > 40 && !used.has(String(fixture.id))) {
        used.add(String(fixture.id));
        rows.push({ ...best, id: String(fixture.id) });
      }
      diagnostic.stats = "Recent 5-game points scored/allowed model";
      diagnostic.bestDisagreement = best?.disagreement ?? null;
      diagnostic.qualifies = !!best && best.disagreement > 40;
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
      ...diagnostics.map((item: any) => ({ fixture: item.fixture, date: item.date, oddsMatched: item.oddsMatched, bookmakers: item.bookmakers, reason: item.statsError || item.oddsError || (item.qualifies ? "Above 40% pick found" : "No pick reached 40% disagreement") }))
    ].sort((a: any, b: any) => Date.parse(a.date) - Date.parse(b.date)),
    fixturesFound: fixtures.length, oddsEvents: events.length,
    season, errors, providers: { fixtures: "API-Basketball (API-Sports)", statistics: "Recent 5 completed games · points for/against", odds: "HoopsAPI · up to five bookmakers" }
  };
}
