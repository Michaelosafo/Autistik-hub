import { json } from "@/lib/ai";
import { adminState } from "@/lib/admin";
import { getTennisStatus, scanTennis } from "@/lib/tennis";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Owner-only, isolated ATP/WTA scanner. */
export async function POST(req: Request) {
  if (!(await adminState()).owner) return json({ error: "Not found." }, 404);
  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === "status") return json(await getTennisStatus());
    if (body.action === "scan") return json(await scanTennis());
    return json({ error: "Unknown tennis action." }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message.slice(0, 300) : String(error) }, 502);
  }
}
