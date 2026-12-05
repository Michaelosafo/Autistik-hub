import {json} from "@/lib/ai";
import {adminState} from "@/lib/admin";
import {getBabyBasketStatus,scanBabyBasket} from "@/lib/baby-basket";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function POST(req:Request){if(!(await adminState()).owner)return json({error:"Not found."},404);const body=await req.json().catch(()=>({}));try{if(body.action==="status")return json(await getBabyBasketStatus());if(body.action==="scan")return json(await scanBabyBasket());return json({error:"Unknown Baby Basket action."},400);}catch(e){return json({error:e instanceof Error?e.message.slice(0,300):String(e)},502);}}
