/**
 * Independent ATP/WTA tennis board.
 * Upcoming fixtures, factual head-to-head and available bookmaker odds come from Tennis API (RapidAPI).
 * Model disagreement is shown only when the provider returns an available model probability.
 */
const BASE = "https://tennis-api-atp-wta-itf.p.rapidapi.com";
const HOST = "tennis-api-atp-wta-itf.p.rapidapi.com";
const cache = new Map<string, { until: number; value: any }>();
const TTL = 5 * 60_000;

async function tennisRequest(tour: "atp" | "wta") {
  const key = process.env.TENNIS_RAPIDAPI_KEY;
  if (!key) throw new Error("Add TENNIS_RAPIDAPI_KEY to Vercel Production. Get it from your Tennis API (ATP WTA ITF) RapidAPI subscription.");
  const cacheKey = "tennis:" + tour;
  const hit = cache.get(cacheKey);
  if (hit && hit.until > Date.now()) return hit.value;
  const url = BASE + "/tennis/v2/upcoming/matches/" + tour + "?group=singles&limit=100&include=all,fixtureDetails,metadata";
  const response = await fetch(url, {
    headers: { "X-RapidAPI-Key": key, "X-RapidAPI-Host": HOST, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000)
  });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.message || data?.error || response.statusText;
    if (response.status === 403) throw new Error("Tennis API rejected the request (403). Check the RapidAPI subscription, key and plan access.");
    if (response.status === 429) throw new Error("Tennis API rate limit reached (429). Wait before scanning again.");
    throw new Error("Tennis API " + tour.toUpperCase() + " (" + response.status + "): " + String(detail).slice(0, 220));
  }
  if (!Array.isArray(data?.matches)) throw new Error("Tennis API returned an unexpected response: expected a matches array.");
  cache.set(cacheKey, { until: Date.now() + TTL, value: data });
  return data;
}

function validPrice(value: any) {
  const n = Number(value);
  return Number.isFinite(n) && n > 1 ? n : null;
}
function implied(price: number) { return 100 / price; }

function normalize(match: any, tour: "ATP" | "WTA") {
  const p1 = match?.player1 || {}, p2 = match?.player2 || {};
  const odds = match?.preMatchOdds || {};
  const p1Price = validPrice(odds.player1 ?? match?.odds?.k1 ?? p1.odd);
  const p2Price = validPrice(odds.player2 ?? match?.odds?.k2 ?? p2.odd);
  const model = match?.modelPrediction || {};
  const modelAvailable = model.available === true &&
    Number.isFinite(Number(model.player1WinProbability)) &&
    Number.isFinite(Number(model.player2WinProbability));
  const p1Model = modelAvailable ? Number(model.player1WinProbability) : null;
  const p2Model = modelAvailable ? Number(model.player2WinProbability) : null;
  const p1Book = p1Price && p2Price ? implied(p1Price) / (implied(p1Price) + implied(p2Price)) * 100 : null;
  const p2Book = p1Book == null ? null : 100 - p1Book;
  const p1Gap = p1Model == null || p1Book == null ? null : Math.abs(p1Model - p1Book);
  const p2Gap = p2Model == null || p2Book == null ? null : Math.abs(p2Model - p2Book);
  const chooseP1 = (p1Gap ?? -1) >= (p2Gap ?? -1);
  const gap = chooseP1 ? p1Gap : p2Gap;
  const p1Name = String(p1.name || "Player 1"), p2Name = String(p2.name || "Player 2");
  return {
    id: String(match?.matchId ?? match?.id ?? [tour,p1Name,p2Name,match?.date].join("-")),
    tour, date: match?.date || null,
    player1: p1Name, player2: p2Name,
    player1Rank: p1.rank ?? p1.ranking ?? null, player2Rank: p2.rank ?? p2.ranking ?? null,
    tournament: String(match?.tournament?.name || "Tournament TBA"),
    country: String(match?.tournament?.country?.name || match?.tournament?.country || ""),
    surface: String(match?.tournament?.court?.name || match?.court || "Surface TBA"),
    round: String(match?.round?.name || ""),
    h2h: String(match?.h2h || "0-0"),
    h2hSummary: match?.h2hSummary || null,
    bookmaker: String(odds.bookmaker || match?.odds?.bookmaker || p1.oddBookmaker || "Available bookmaker feed"),
    player1Odds: p1Price, player2Odds: p2Price,
    player1Model: p1Model, player2Model: p2Model,
    player1Book: p1Book == null ? null : +p1Book.toFixed(1),
    player2Book: p2Book == null ? null : +p2Book.toFixed(1),
    disagreement: gap == null ? null : +gap.toFixed(1),
    selection: gap == null ? null : (chooseP1 ? p1Name : p2Name),
    counterSelection: gap == null ? null : (chooseP1 ? p2Name : p1Name),
    counterOdds: gap == null ? null : (chooseP1 ? p2Price : p1Price),
    counterModel: gap == null ? null : (chooseP1 ? p2Model : p1Model),
    oddsAvailable: p1Price != null && p2Price != null,
    modelAvailable
  };
}

export async function getTennisStatus() {
  return {
    apiKeyConfigured: !!process.env.TENNIS_RAPIDAPI_KEY,
    fixtureProvider: "Tennis API · ATP + WTA",
    statisticsProvider: "Tennis API · head-to-head and tournament/surface metadata",
    oddsProvider: "Tennis API · pre-match bookmaker odds",
    modelProvider: "Tennis API · model probabilities when included in the subscribed plan",
    requiredSecret: "TENNIS_RAPIDAPI_KEY",
    cacheMinutes: 5
  };
}

export async function scanTennis() {
  const errors: string[] = [];
  const results = await Promise.allSettled([tennisRequest("atp"), tennisRequest("wta")]);
  const matches: any[] = [];
  const providerCounts: any = { atp: 0, wta: 0 };
  for (let i = 0; i < results.length; i++) {
    const tour = i === 0 ? "ATP" : "WTA";
    const result = results[i];
    if (result.status === "rejected") {
      errors.push(tour + ": " + (result.reason instanceof Error ? result.reason.message : String(result.reason)));
      continue;
    }
    const rows = result.value.matches.map((item: any) => normalize(item, tour as "ATP" | "WTA"));
    providerCounts[tour.toLowerCase()] = rows.length;
    matches.push(...rows);
  }
  const now = Date.now();
  const upcoming = matches.filter(row => !row.date || (Number.isFinite(Date.parse(row.date)) && Date.parse(row.date) > now))
    .sort((a,b) => (Date.parse(a.date || "") || Number.MAX_SAFE_INTEGER) - (Date.parse(b.date || "") || Number.MAX_SAFE_INTEGER));
  const qualifying = upcoming.filter(row => row.disagreement != null && row.disagreement > 40)
    .sort((a,b) => Number(b.disagreement) - Number(a.disagreement));
  return {
    matches: upcoming,
    rows: qualifying,
    fixturesFound: upcoming.length,
    qualifyingCount: qualifying.length,
    providerCounts,
    errors,
    providers: {
      fixtures: "Tennis API · ATP + WTA",
      statistics: "Factual head-to-head · tournament · surface",
      odds: "Pre-match bookmaker prices · Pinnacle/Marathonbet where available",
      model: "Provider model probabilities when available on the subscribed plan"
    }
  };
}
