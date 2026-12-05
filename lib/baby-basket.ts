/**
 * Baby Basket — independent NBA predictions scanner.
 * Fixtures and recent team results: API-Sports API-Basketball.
 * Match-winner prices: The Odds API. Does not read or write the legacy Basketball board.
 */
const BASE = "https://v1.basketball.api-sports.io";
const ODDS_BASE = "https://api.the-odds-api.com/v4";
const LEAGUE = 12; // NBA in API-Basketball
const cache = new Map<string, { until: number; value: any }>();
const TTL = 5 * 60_000;
const seasonFor = (d = new Date()) => d.getUTCMonth() >= 8 ? d.getUTCFullYear() + "-" + (d.getUTCFullYear() + 1) : (d.getUTCFullYear() - 1) + "-" + d.getUTCFullYear();
const clean = (s: any) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");

async function apiBasketball(path: string) {
  // Prefer a dedicated direct API-Sports key. If the project only has its shared
  // RapidAPI key, use API-Basketball's RapidAPI host and required headers.
  const directKey = process.env.BABY_BASKET_API_KEY || process.env.API_BASKETBALL_KEY || process.env.API_SPORTS_BASKETBALL_KEY;
  const rapidKey = process.env.RAPIDAPI_KEY;
  if (!directKey && !rapidKey) throw new Error("Add BABY_BASKET_API_KEY (direct API-Sports) or configure RAPIDAPI_KEY with an API-Basketball subscription in Vercel Production.");
  const hit = cache.get("api:" + path);
  if (hit && hit.until > Date.now()) return hit.value;
  const usingRapidApi = !directKey && !!rapidKey;
  const url = usingRapidApi ? "https://api-basketball.p.rapidapi.com" + path : BASE + path;
  const headers: Record<string,string> = directKey
    ? { "x-apisports-key": directKey, Accept: "application/json" }
    : { "x-rapidapi-key": rapidKey!, "x-rapidapi-host": "api-basketball.p.rapidapi.com", Accept: "application/json" };
  const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(data?.response) || (Array.isArray(data?.errors) && data.errors.length)) {
    const detail = Array.isArray(data?.errors) ? JSON.stringify(data.errors) : data?.message || response.statusText;
    throw new Error("API-Basketball (" + (usingRapidApi ? "RapidAPI " : "API-Sports ") + response.status + "): " + String(detail).slice(0, 220));
  }
  cache.set("api:" + path, { until: Date.now() + TTL, value: data.response });
  return data.response;
}
async function oddsEvents() {
  const key = process.env.BABY_BASKET_ODDS_API_KEY || process.env.THE_ODDS_API_KEY || process.env.ODDS_API_KEY;
  if (!key) throw new Error("Add BABY_BASKET_ODDS_API_KEY to Vercel Production (The Odds API key).");
  const hit = cache.get("baby-odds");
  if (hit && hit.until > Date.now()) return hit.value;
  const url = new URL(ODDS_BASE + "/sports/basketball_nba/odds/");
  url.searchParams.set("apiKey", key);
  url.searchParams.set("regions", "us,uk,eu,au");
  url.searchParams.set("markets", "h2h");
  url.searchParams.set("oddsFormat", "decimal");
  const response = await fetch(url.toString(), { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(data)) throw new Error("The Odds API (" + response.status + "): " + String(data?.message || data?.error || response.statusText).slice(0, 220));
  cache.set("baby-odds", { until: Date.now() + TTL, value: data });
  return data;
}
function avg(a: number[]) { return a.length ? a.reduce((x,y)=>x+y,0)/a.length : 0; }
function cdf(z: number) {
  const sign = z < 0 ? -1 : 1, x = Math.abs(z) / Math.sqrt(2), t = 1 / (1 + .3275911*x);
  const erf = 1 - (((((1.061405429*t-1.453152027)*t)+1.421413741)*t-.284496736)*t+.254829592)*t*Math.exp(-x*x);
  return Math.max(.001, Math.min(.999, .5*(1+sign*erf)));
}
function teamId(g: any, side: "home"|"away") { return String(g?.teams?.[side]?.id ?? ""); }
function teamName(g: any, side: "home"|"away") { return String(g?.teams?.[side]?.name ?? ""); }
function score(g: any, side: "home"|"away") { const n=Number(g?.scores?.[side]?.total); return Number.isFinite(n) ? n : null; }
async function recent(team: string, season: string) {
  const games = await apiBasketball("/games?league="+LEAGUE+"&season="+encodeURIComponent(season)+"&team="+encodeURIComponent(team));
  return games.filter((g:any)=>["FT","AOT"].includes(String(g?.status?.short || "").toUpperCase()))
    .map((g:any)=> {
      const home=score(g,"home"), away=score(g,"away");
      if(home===null || away===null) return null;
      const isHome=teamId(g,"home")===team;
      return { scored:isHome?home:away, allowed:isHome?away:home, date:String(g?.date?.timestamp || g?.date?.start || "") };
    }).filter(Boolean).sort((a:any,b:any)=>String(b.date).localeCompare(String(a.date))).slice(0,5) as {scored:number;allowed:number;date:string}[];
}
function eventMatch(e:any,g:any) {
  const h=clean(teamName(g,"home")), a=clean(teamName(g,"away"));
  return clean(e.home_team)===h && clean(e.away_team)===a;
}
export async function getBabyBasketStatus() {
  return {
    statsKeyConfigured: !!(process.env.BABY_BASKET_API_KEY || process.env.API_BASKETBALL_KEY || process.env.API_SPORTS_BASKETBALL_KEY || process.env.RAPIDAPI_KEY),
    oddsKeyConfigured: !!(process.env.BABY_BASKET_ODDS_API_KEY || process.env.THE_ODDS_API_KEY || process.env.ODDS_API_KEY),
    fixturesProvider:"API-Sports · API-Basketball · NBA",
    statisticsProvider:"API-Sports · last five completed team games",
    oddsProvider:"The Odds API · NBA moneyline (h2h)"
  };
}
export async function scanBabyBasket() {
  const season=seasonFor(), now=new Date(), fixtures:any[]=[], errors:string[]=[];
  const dates:string[]=[];
  for(let i=0;i<7;i++){const d=new Date(now);d.setUTCDate(d.getUTCDate()+i);dates.push(d.toISOString().slice(0,10));}
  try {
    const daily=await Promise.all(dates.map(date=>apiBasketball("/games?league="+LEAGUE+"&season="+encodeURIComponent(season)+"&date="+date+"&timezone=Africa%2FAccra")));
    const unique=new Map<string,any>();
    for(const list of daily) for(const g of list) if(String(g?.status?.short||"").toUpperCase()==="NS" && teamName(g,"home") && teamName(g,"away")) {
      const ts=Number(g?.date?.timestamp)*1000;
      if(!Number.isFinite(ts)||ts>now.getTime()) unique.set(String(g.id),g);
    }
    fixtures.push(...[...unique.values()].sort((a,b)=>Number(a?.date?.timestamp)-Number(b?.date?.timestamp)));
  } catch(e) { errors.push("Fixtures: "+(e instanceof Error?e.message:String(e))); }
  let odds:any[]=[];
  try { odds=await oddsEvents(); } catch(e) { errors.push("Odds: "+(e instanceof Error?e.message:String(e))); }
  const futureOdds=odds.filter(e=>Date.parse(e.commence_time)>now.getTime());
  const rows:any[]=[], diagnostics:any[]=[];
  for(const g of fixtures) {
    const home=teamName(g,"home"), away=teamName(g,"away"), date=new Date(Number(g?.date?.timestamp)*1000).toISOString();
    const diag:any={fixture:home+" vs "+away,date,reason:""};
    try {
      const event=futureOdds.find(e=>eventMatch(e,g));
      if(!event){diag.reason="No exact matching NBA moneyline event in The Odds API.";diagnostics.push(diag);continue;}
      const [hg,ag]=await Promise.all([recent(teamId(g,"home"),season),recent(teamId(g,"away"),season)]);
      if(hg.length<3||ag.length<3){diag.reason="Insufficient recent completed games (need at least three per team).";diagnostics.push(diag);continue;}
      const homePF=avg(hg.map(x=>x.scored)),homePA=avg(hg.map(x=>x.allowed)),awayPF=avg(ag.map(x=>x.scored)),awayPA=avg(ag.map(x=>x.allowed));
      const expectedHome=(homePF+awayPA)/2+2.2, expectedAway=(awayPF+homePA)/2, margin=expectedHome-expectedAway;
      const pHome=cdf(margin/13.5)*100,pAway=(1-cdf(margin/13.5))*100;
      const candidates:any[]=[];
      for(const book of (event.bookmakers||[]).slice(0,5)) {
        const market=(book.markets||[]).find((m:any)=>m.key==="h2h");
        const outs=market?.outcomes||[];
        const oh=outs.find((o:any)=>clean(o.name)===clean(home)),oa=outs.find((o:any)=>clean(o.name)===clean(away));
        if(!oh||!oa||Number(oh.price)<=1||Number(oa.price)<=1) continue;
        const rawH=1/Number(oh.price),rawA=1/Number(oa.price),sum=rawH+rawA;
        for(const side of [{name:home,price:Number(oh.price),model:pHome,market:rawH/sum*100,counter:away,counterPrice:Number(oa.price),counterModel:pAway,counterMarket:rawA/sum*100},{name:away,price:Number(oa.price),model:pAway,market:rawA/sum*100,counter:home,counterPrice:Number(oh.price),counterModel:pHome,counterMarket:rawH/sum*100}]) {
          candidates.push({selection:side.name,odds:side.price,modelProbability:+side.model.toFixed(1),bookmakerProbability:+side.market.toFixed(1),counterSelection:side.counter,counterOdds:side.counterPrice,counterModelProbability:+side.counterModel.toFixed(1),counterBookmakerProbability:+side.counterMarket.toFixed(1),disagreement:+Math.abs(side.model-side.market).toFixed(1),bookmaker:String(book.title||book.key||"Bookmaker")});
        }
      }
      candidates.sort((a,b)=>b.disagreement-a.disagreement);
      const best=candidates[0];
      diag.reason=best?"Best market comparison computed.":"No bookmaker supplied both team moneyline prices.";
      diag.bestDisagreement=best?.disagreement??null;diag.bookmakers=(event.bookmakers||[]).slice(0,5).map((b:any)=>b.title||b.key);
      if(best && best.disagreement>50) rows.push({id:String(g.id),home,away,date,...best,expectedHome:+expectedHome.toFixed(1),expectedAway:+expectedAway.toFixed(1),homeForm:hg.map(x=>x.scored+"-"+x.allowed),awayForm:ag.map(x=>x.scored+"-"+x.allowed)});
    } catch(e) { diag.reason=e instanceof Error?e.message:String(e); }
    diagnostics.push(diag);
  }
  rows.sort((a,b)=>b.disagreement-a.disagreement);
  return {fixtures:fixtures.map(g=>({id:String(g.id),fixture:teamName(g,"home")+" vs "+teamName(g,"away"),date:new Date(Number(g?.date?.timestamp)*1000).toISOString()})),rows,diagnostics,errors,season,providers:{fixtures:"API-Sports API-Basketball",statistics:"API-Sports · last five completed games",odds:"The Odds API · up to five bookmakers"}};
}
