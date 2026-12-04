/**
 * AUTISTIK Tennis — ATP/WTA odds + model disagreement scanner.
 * RapidAPI Tennis API supplies factual fixtures, bookmaker prices and (on ULTRA/MEGA)
 * independent model probabilities. We never substitute bookmaker-implied probabilities
 * for the independent model: without modelPrediction, a match cannot qualify.
 */
const BASE = "https://tennis-api-atp-wta-itf.p.rapidapi.com";
const HOST = "tennis-api-atp-wta-itf.p.rapidapi.com";
const cache = new Map<string, { until: number; value: any }>();
const TTL = 5 * 60_000;
const rapidApiKey = () => process.env.RAPIDAPI_KEY || process.env.TENNIS_RAPIDAPI_KEY || process.env.LIVETENNISAPI_KEY;

async function tennisRequest(tour: "atp" | "wta") {
  const key = rapidApiKey();
  if (!key) throw new Error("Add RAPIDAPI_KEY to Vercel Production for the RapidAPI Tennis API.");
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
    if (response.status === 403) throw new Error("RapidAPI Tennis access denied. Confirm the Tennis API subscription is active for this key.");
    if (response.status === 429) throw new Error("RapidAPI Tennis quota/rate limit reached. Check the subscription allowance.");
    throw new Error("RapidAPI Tennis " + tour.toUpperCase() + " (" + response.status + "): " + String(detail).slice(0, 220));
  }
  if (!Array.isArray(data?.matches)) throw new Error("RapidAPI Tennis returned an unexpected response: expected a matches array.");
  cache.set(cacheKey, { until: Date.now() + TTL, value: data });
  return data;
}

function decimal(value: any) {
  const n = Number(value);
  return Number.isFinite(n) && n > 1 ? n : null;
}
function bookmakerProbabilities(match: any) {
  const p1 = decimal(match?.preMatchOdds?.player1 ?? match?.player1?.odd ?? match?.odds?.k1);
  const p2 = decimal(match?.preMatchOdds?.player2 ?? match?.player2?.odd ?? match?.odds?.k2);
  if (!p1 || !p2) return null;
  const raw1 = 1 / p1, raw2 = 1 / p2, total = raw1 + raw2;
  return {
    player1: raw1 / total * 100,
    player2: raw2 / total * 100,
    odds1: p1,
    odds2: p2,
    bookmaker: String(match?.metadata?.preMatchOdds?.bookmaker || match?.preMatchOdds?.bookmaker || match?.odds?.bookmaker || match?.player1?.oddBookmaker || "Bookmaker")
  };
}
function normalize(match: any, tour: "ATP" | "WTA") {
  const p1 = match?.player1 || {}, p2 = match?.player2 || {};
  const h2h = match?.h2hSummary || {};
  const odds = bookmakerProbabilities(match);
  const prediction = match?.modelPrediction || {};
  const modelAvailable = prediction?.available === true &&
    Number.isFinite(Number(prediction?.player1WinProbability)) &&
    Number.isFinite(Number(prediction?.player2WinProbability));
  const model1 = modelAvailable ? Number(prediction.player1WinProbability) : null;
  const model2 = modelAvailable ? Number(prediction.player2WinProbability) : null;
  let candidate: any = null;
  if (odds && modelAvailable) {
    // The market-favoured side is the source selection; the counter is the
    // opposing side AUTISTIK's independent model rates more highly.
    const options = [
      { selection: String(p1.name || "Player 1"), counterSelection: String(p2.name || "Player 2"), model: model1, market: odds.player1, counterModel: model2, counterMarket: odds.player2, price: odds.odds1, counterPrice: odds.odds2 },
      { selection: String(p2.name || "Player 2"), counterSelection: String(p1.name || "Player 1"), model: model2, market: odds.player2, counterModel: model1, counterMarket: odds.player1, price: odds.odds2, counterPrice: odds.odds1 }
    ].filter(x => x.model != null && x.market > x.model);
    options.sort((a,b) => (b.market-b.model) - (a.market-a.model));
    const best = options[0];
    if (best) {
      const gap = Math.abs(best.model - best.market);
      candidate = {
        selection: best.selection,
        counterSelection: best.counterSelection,
        modelProbability: +best.model.toFixed(1),
        bookmakerProbability: +best.market.toFixed(1),
        counterModelProbability: +best.counterModel.toFixed(1),
        counterBookmakerProbability: +best.counterMarket.toFixed(1),
        odds: best.price,
        counterOdds: best.counterPrice,
        disagreement: +gap.toFixed(1),
        bookmaker: odds.bookmaker
      };
    }
  }
  return {
    id: String(match?.matchId ?? match?.id ?? [tour,p1.name,p2.name,match?.date].join("-")),
    tour,
    date: match?.date || match?.startTime || null,
    player1: String(p1.name || "Player 1"),
    player2: String(p2.name || "Player 2"),
    player1Rank: p1.rank ?? p1.ranking ?? null,
    player2Rank: p2.rank ?? p2.ranking ?? null,
    player1Country: p1.country?.name || p1.country || null,
    player2Country: p2.country?.name || p2.country || null,
    tournament: String(match?.tournament?.name || "Tournament TBA"),
    country: String(match?.tournament?.country?.name || match?.tournament?.country || ""),
    surface: String(match?.tournament?.court?.name || match?.court || "Surface TBA"),
    round: String(match?.round?.name || ""),
    h2h: String(match?.h2h || "Not supplied"),
    h2hSummary: {
      matchCount: h2h.matchCount ?? h2h.totalMatches ?? null,
      player1Wins: h2h.player1Wins ?? null,
      player2Wins: h2h.player2Wins ?? null
    },
    status: String(match?.status?.name || match?.status || "Scheduled"),
    modelAvailable,
    modelSource: String(prediction?.source || ""),
    modelRestricted: prediction?.error === "plan_restricted" || prediction?.requiredPlan === "ULTRA",
    oddsAvailable: !!odds,
    oddsBookmaker: odds?.bookmaker || null,
    signal: candidate && candidate.disagreement >= 40 ? candidate : null,
    diagnostic: !odds ? "No two-sided match-winner odds supplied" :
      !modelAvailable ? "Independent model probabilities unavailable on this API plan or for this match" :
      candidate && candidate.disagreement >= 40 ? "Qualifies at 40%+ disagreement" : "Below 40% disagreement"
  };
}

export async function getTennisStatus() {
  const keyConfigured = !!rapidApiKey();
  return {
    apiKeyConfigured: keyConfigured,
    requiredSecret: "RAPIDAPI_KEY",
    plan: "RapidAPI Tennis API · subscription-dependent",
    fixtureProvider: "Tennis API · ATP + WTA",
    statisticsProvider: "Player rankings · H2H · tournament · surface metadata",
    oddsProvider: "Tennis API · pre-match bookmaker odds",
    predictionProvider: "SportsAPI365 independent model probabilities · ULTRA/MEGA plan required",
    disagreementThreshold: "40%+ (percentage-point difference)",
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
  const upcoming = matches
    .filter(row => !row.date || (Number.isFinite(Date.parse(row.date)) && Date.parse(row.date) > now))
    .sort((a,b) => (Date.parse(a.date || "") || Number.MAX_SAFE_INTEGER) - (Date.parse(b.date || "") || Number.MAX_SAFE_INTEGER));
  const rows = upcoming
    .filter(match => match.signal)
    .map(match => ({ ...match.signal, id: match.id, date: match.date, tour: match.tour, home: match.player1, away: match.player2, tournament: match.tournament, surface: match.surface, round: match.round, h2h: match.h2h, oddsBookmaker: match.oddsBookmaker, modelSource: match.modelSource }))
    .sort((a,b) => b.disagreement - a.disagreement);
  const diagnostics = upcoming.map(match => ({
    fixture: match.player1 + " vs " + match.player2,
    date: match.date,
    tour: match.tour,
    oddsMatched: match.oddsAvailable,
    modelAvailable: match.modelAvailable,
    qualifies: !!match.signal,
    reason: match.diagnostic,
    bookmaker: match.oddsBookmaker,
    modelSource: match.modelSource
  }));
  const restrictedCount = upcoming.filter(match => match.modelRestricted).length;
  return {
    matches: upcoming,
    rows,
    diagnostics,
    fixturesFound: upcoming.length,
    qualifyingMatches: rows.length,
    providerCounts,
    restrictedCount,
    errors,
    providers: {
      fixtures: "RapidAPI Tennis API · ATP + WTA",
      statistics: "RapidAPI Tennis API · rankings · H2H · tournament and surface metadata",
      odds: "RapidAPI Tennis API · pre-match bookmaker odds",
      predictions: "SportsAPI365 model probabilities where plan and match coverage allow"
    }
  };
}
