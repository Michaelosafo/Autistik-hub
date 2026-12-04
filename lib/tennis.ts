/**
 * AUTISTIK Tennis — free-data phase.
 * Uses the Tennis API ATP/WTA free tier for fixtures and factual match metadata.
 * Odds and provider-generated predictions are deliberately not requested or displayed.
 */
const BASE = "https://tennis-api-atp-wta-itf.p.rapidapi.com";
const HOST = "tennis-api-atp-wta-itf.p.rapidapi.com";
const cache = new Map<string, { until: number; value: any }>();
const TTL = 10 * 60_000;

async function tennisRequest(tour: "atp" | "wta") {
  const key = process.env.TENNIS_RAPIDAPI_KEY;
  if (!key) throw new Error("Add a free Tennis API RapidAPI key as TENNIS_RAPIDAPI_KEY in Vercel Production.");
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
    if (response.status === 403) throw new Error("Tennis API access denied. Check that the free plan is subscribed and the RapidAPI key is correct.");
    if (response.status === 429) throw new Error("Free Tennis API daily quota/rate limit reached. The scanner will work again when the quota resets.");
    throw new Error("Tennis API " + tour.toUpperCase() + " (" + response.status + "): " + String(detail).slice(0, 220));
  }
  if (!Array.isArray(data?.matches)) throw new Error("Tennis API returned an unexpected response: expected a matches array.");
  cache.set(cacheKey, { until: Date.now() + TTL, value: data });
  return data;
}

function normalize(match: any, tour: "ATP" | "WTA") {
  const p1 = match?.player1 || {}, p2 = match?.player2 || {};
  const h2h = match?.h2hSummary || {};
  return {
    id: String(match?.matchId ?? match?.id ?? [tour,p1.name,p2.name,match?.date].join("-")),
    tour,
    date: match?.date || null,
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
    status: String(match?.status?.name || match?.status || "Scheduled")
  };
}

export async function getTennisStatus() {
  return {
    apiKeyConfigured: !!process.env.TENNIS_RAPIDAPI_KEY,
    plan: "Free tier",
    dailyAllowance: "50 requests/day (provider quota; confirm current account limits)",
    fixtureProvider: "Tennis API · ATP + WTA",
    statisticsProvider: "Tennis API · player rankings, H2H and match/tournament metadata where supplied",
    oddsProvider: "Not connected · planned for a later phase",
    predictionProvider: "Not enabled · build AUTISTIK model after statistics coverage is validated",
    requiredSecret: "TENNIS_RAPIDAPI_KEY",
    cacheMinutes: 10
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

  return {
    matches: upcoming,
    fixturesFound: upcoming.length,
    providerCounts,
    errors,
    providers: {
      fixtures: "Tennis API · ATP + WTA · free tier",
      statistics: "Player rankings · H2H · tournament · surface metadata where supplied",
      odds: "Not connected yet",
      predictions: "Not enabled yet"
    }
  };
}
