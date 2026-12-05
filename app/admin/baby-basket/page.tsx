import {notFound} from "next/navigation";
import {adminState} from "@/lib/admin";
import BabyBasketBoard from "@/components/BabyBasketBoard";
export const dynamic="force-dynamic";
export const metadata={title:"Baby Basket · AUTISTIK Hub",robots:{index:false,follow:false}};
export default async function BabyBasketPage(){if(!(await adminState()).owner)notFound();return <div className="stack"><header><div className="dz-kick">OWNER · BABY BASKET</div><h1>🍼 Baby Basket Predictions</h1><p className="muted">An independent NBA straight-win scanner using API-Sports statistics and The Odds API bookmaker prices.</p></header><BabyBasketBoard/></div>;}
