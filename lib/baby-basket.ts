/**
 * Baby Basket — independent NBA scanner.
 * Reuses the original Basketball board's free-tier providers:
 * API Ninjas for fixtures/recent team stats and HoopsAPI for bookmaker odds.
 * Does not read or write the legacy Basketball board.
 */
const NINJAS_BASE = "https://api.api-ninjas.com/v1";
const HOOPS_BASE = "https://hoopsapi.com/api/v1";
const cache = new Map<string, { until: number; value: any }>();
const TTL = 5 * 60_000;
const seasonFor = (d = new Date()) => d.getUTCMonth() >= 8 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
const clean = (s: any) => String(s || "").toLowerCase().normalize("NFKD")
  .replace(/[\\u0300-\\u036f]/g, "").replace(/\\b(basketball|club|team)\\b/g, " ")
  .replace(/\\blos angeles\\b/g, "la").replace(/[^a-z0-9]+/g, " ").trim().replace(/\\s+/g, " ");

async function apiNinjas(path: string) {
  const key = process.env.API_NINJAS_KEY;
  if (!key) throw new Error("API Ninjas key is missing. Configure API_NINJAS_KEY in Vercel Production.");
  const hit = cache.get("ninjas:" + path);
  if (hit && hit.until > Date.now()) return hit.value;
  const response = await fetch(NINJAS_BASE + path, {
    headers: { "X-Api-Key": key, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000)
  });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(data)) {
    throw new Error("API Ninjas (" + response.status + "): " + String(data?.error || data?.message || response.statusText).slice(0, 220));
  }
  cache.set("ninjas:" + path, { until: Date.now() + TTL, value: data });
  return data;
}
function easternDate(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value || "";
  return get("year") + "-" + get("month") + "-" + get("day");
}
function normalizeFixture(g: any) {
  const home = g?.home_team || {}, away = g?.away_team || {};
  return {
    id: String(g?.game_id || ""),
    home: String(home.name || ""),
    away: String(away.name || ""),
    homeId: String(home.abbreviation || home.team_id || home.name || ""),
    awayId: String(away.abbreviation || away.team_id || away.name || ""),
    date: String(g?.start_time || "")
  };
}
async function hoopsOdds() {
  const key = process.env.HOOPS_API_KEY;
  if (!key) throw new Error("HoopsAPI key is missing. Configure HOOPS_API_KEY in Vercel Production.");
  const hit = cache.get("hoops-odds");
  if (hit && hit.until > Date.now()) return hit.value;
  const response = await fetch(HOOPS_BASE + "/games?competition=NBA", {
    headers: { Authorization: "Bearer " + key, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000)
  });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("HoopsAPI (" + response.status + "): " + String(data?.message || data?.error || response.statusText).slice(0, 220));
  if (!Array.isArray(data?.games)) throw new Error("HoopsAPI returned an unexpected response; expected a games array.");
  const events = data.games.map((g: any) => {
    const full = g?.periods?.ft || g?.providers || {};
    const bookmakers = Object.entries(full).map(([key, markets]: [string, any]) => {
      const ml = markets?.moneyline;
      const outcomes = ml && Number(ml.home) > 1 && Number(ml.away) > 1
        ? [{ name: String(g.home || ""), price: Number(ml.home) }, { name: String(g.away || ""), price: Number(ml.away) }]
        : [];
      return { key, title: key, markets: outcomes.length ? [{ key: "h2h", outcomes }] : [] };
    }).filter((b: any) => b.markets.length);
    return { id: String(g.game_id ?? g.id ?? ""), home_team: String(g.home || ""), away_team: String(g.away || ""), commence_time: String(g.start_time || ""), bookmakers };
  });
  cache.set("hoops-odds", { until: Date.now() + 5 * 60_000, value: events });
  return events;
}
function avg(a: number[]) { return a.length ? a.reduce((x,y)=>x+y,0)/a.length : 0; }
function cdf(z: number) {
  const sign = z < 0 ? -1 : 1, x = Math.abs(z) / Math.sqrt(2), t = 1 / (1 + .3275911*x);
  const erf = 1 - (((((1.061405429*t-1.453152027)*t)+1.421413741)*t-.284496736)*t+.254829592)*t*Math.exp(-x*x);
  return Math.max(.001, Math.min(.999, .5*(1+sign*erf)));
}
async function recent(team: string, season: number) {
  const games = await apiNinjas("/basketballgames?league=nba&team="+encodeURIComponent(team)+"&season="+season+"&status=final");
  return games.filter((g:any)=>String(g?.status||"").toLowerCase()==="final")
    .map((g:any)=>{
      const homeId=String(g?.home_team?.abbreviation||g?.home_team?.team_id||"");
      const awayId=String(g?.away_team?.abbreviation||g?.away_team?.team_id||"");
      const hs=Number(g?.home_score),as=Number(g?.away_score);
      if(!Number.isFinite(hs)||!Number.isFinite(as)) return null;
      if(homeId.toLowerCase()===team.toLowerCase()) return {scored:hs,allowed:as,date:String(g?.start_time||"")};
      if(awayId.toLowerCase()===team.toLowerCase()) return {scored:as,allowed:hs,date:String(g?.start_time||"")};
      return null;
    }).filter(Boolean).sort((a:any,b:any)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,5) as {scored:number;allowed:number;date:string}[];
}
function eventMatch(e:any,g:any) { return clean(e.home_team)===clean(g.home) && clean(e.away_team)===clean(g.away); }
export async function getBabyBasketStatus() {
  return {
    statsKeyConfigured: !!process.env.API_NINJAS_KEY,
    oddsKeyConfigured: !!process.env.HOOPS_API_KEY,
    fixturesProvider:"API Ninjas · NBA",
    statisticsProvider:"API Ninjas · last five completed team games",
    oddsProvider:"HoopsAPI · NBA moneyline (h2h)"
  };
}
export async function scanBabyBasket() {
  const season=seasonFor(), now=new Date(), fixtures:any[]=[], errors:string[]=[];
  try {
    const dates:string[]=[];
    for(let i=0;i<7;i++){const d=new Date(now.getTime()+i*24*60*60_000),key=easternDate(d);if(!dates.includes(key))dates.push(key);}
    const daily=await Promise.all(dates.map(date=>apiNinjas("/basketballgames?league=nba&date="+date)));
    const unique=new Map<string,any>();
    for(const list of daily) for(const raw of list) {
      if(String(raw?.status||"").toLowerCase()!=="scheduled"||!raw?.home_team?.name||!raw?.away_team?.name) continue;
      const g=normalizeFixture(raw), kickoff=Date.parse(g.date);
      if(Number.isFinite(kickoff)&&kickoff>now.getTime()) unique.set(g.id||[g.homeId,g.awayId,g.date].join("|"),g);
    }
    fixtures.push(...[...unique.values()].sort((a,b)=>Date.parse(a.date)-Date.parse(b.date)));
  } catch(e) { errors.push("Fixtures: "+(e instanceof Error?e.message:String(e))); }
  let odds:any[]=[];
  try { odds=await hoopsOdds(); } catch(e) { errors.push("Odds: "+(e instanceof Error?e.message:String(e))); }
  const futureOdds=odds.filter(e=>Date.parse(e.commence_time)>now.getTime());
  const rows:any[]=[], diagnostics:any[]=[];
  for(const g of fixtures) {
    const diag:any={fixture:g.home+" vs "+g.away,date:g.date,reason:""};
    try {
      const event=futureOdds.find(e=>eventMatch(e,g));
      if(!event){diag.reason="No exact matching NBA moneyline event in HoopsAPI.";diagnostics.push(diag);continue;}
      const [hg,ag]=await Promise.all([recent(g.homeId,season),recent(g.awayId,season)]);
      if(hg.length<3||ag.length<3){diag.reason="Insufficient recent completed games (need at least three per team).";diagnostics.push(diag);continue;}
      const homePF=avg(hg.map(x=>x.scored)),homePA=avg(hg.map(x=>x.allowed)),awayPF=avg(ag.map(x=>x.scored)),awayPA=avg(ag.map(x=>x.allowed));
      const expectedHome=(homePF+awayPA)/2+2.2,expectedAway=(awayPF+homePA)/2,margin=expectedHome-expectedAway;
      const pHome=cdf(margin/13.5)*100,pAway=(1-cdf(margin/13.5))*100,candidates:any[]=[];
      for(const book of (event.bookmakers||[]).slice(0,5)) {
        const market=(book.markets||[]).find((m:any)=>m.key==="h2h"),outs=market?.outcomes||[];
        const oh=outs.find((o:any)=>clean(o.name)===clean(g.home)),oa=outs.find((o:any)=>clean(o.name)===clean(g.away));
        if(!oh||!oa||Number(oh.price)<=1||Number(oa.price)<=1) continue;
        const rawH=1/Number(oh.price),rawA=1/Number(oa.price),sum=rawH+rawA;
        for(const side of [
          {name:g.home,price:Number(oh.price),model:pHome,market:rawH/sum*100,counter:g.away,counterPrice:Number(oa.price),counterModel:pAway,counterMarket:rawA/sum*100},
          {name:g.away,price:Number(oa.price),model:pAway,market:rawA/sum*100,counter:g.home,counterPrice:Number(oh.price),counterModel:pHome,counterMarket:rawH/sum*100}
        ]) candidates.push({selection:side.name,odds:side.price,modelProbability:+side.model.toFixed(1),bookmakerProbability:+side.market.toFixed(1),counterSelection:side.counter,counterOdds:side.counterPrice,counterModelProbability:+side.counterModel.toFixed(1),counterBookmakerProbability:+side.counterMarket.toFixed(1),disagreement:+Math.abs(side.model-side.market).toFixed(1),bookmaker:String(book.title||book.key||"Bookmaker")});
      }
      candidates.sort((a,b)=>b.disagreement-a.disagreement);
      const best=candidates[0];diag.reason=best?"Best moneyline comparison computed.":"No bookmaker supplied both team moneyline prices.";
      diag.bestDisagreement=best?.disagreement??null;diag.bookmakers=(event.bookmakers||[]).slice(0,5).map((b:any)=>b.title||b.key);
      if(best&&best.disagreement>50) rows.push({id:g.id,home:g.home,away:g.away,date:new Date(g.date).toISOString(),...best,expectedHome:+expectedHome.toFixed(1),expectedAway:+expectedAway.toFixed(1),homeForm:hg.map(x=>x.scored+"-"+x.allowed),awayForm:ag.map(x=>x.scored+"-"+x.allowed)});
    } catch(e) { diag.reason=e instanceof Error?e.message:String(e); }
    diagnostics.push(diag);
  }
  rows.sort((a,b)=>b.disagreement-a.disagreement);
  return {fixtures:fixtures.map(g=>({id:g.id,fixture:g.home+" vs "+g.away,date:new Date(g.date).toISOString()})),rows,diagnostics,errors,season,providers:{fixtures:"API Ninjas NBA",statistics:"API Ninjas · last five completed games",odds:"HoopsAPI · up to five bookmakers"}};
}
