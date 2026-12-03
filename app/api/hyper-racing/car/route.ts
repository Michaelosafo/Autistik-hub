const CAR_MODEL_URL = "https://cdn.mint.gg/owned-artifacts/a48562173ee793d79703636cb0ccc623ae9b75bd3299837797fbad45f7dc6946";

export const revalidate = 86400;

export async function GET() {
  try {
    const upstream = await fetch(CAR_MODEL_URL, { next: { revalidate: 86400 } });
    if (!upstream.ok || !upstream.body) {
      return new Response("Car model is temporarily unavailable", { status: 502 });
    }
    return new Response(upstream.body, {
      headers: {
        "Content-Type": "model/gltf-binary",
        "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch {
    return new Response("Car model is temporarily unavailable", { status: 502 });
  }
}
