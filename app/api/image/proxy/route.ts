import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 20;

const ALLOWED_HOSTS = new Set(["files.oaiusercontent.com", "oaidalleapiprodscus.blob.core.windows.net"]);
function isAllowedHost(hostname: string) { return ALLOWED_HOSTS.has(hostname) || hostname.endsWith(".oaiusercontent.com"); }

export async function GET(req: Request) {
  try {
    const raw = new URL(req.url).searchParams.get("url");
    if (!raw) return NextResponse.json({ erro: "URL da imagem ausente." }, { status: 400 });
    const target = new URL(raw);
    if (target.protocol !== "https:" || !isAllowedHost(target.hostname)) return NextResponse.json({ erro: "Origem de imagem não permitida." }, { status: 400 });
    const upstream = await fetch(target, { signal: AbortSignal.timeout(15000), redirect: "error", headers: { Accept: "image/*" } });
    if (!upstream.ok) return NextResponse.json({ erro: "A origem da imagem respondeu HTTP " + upstream.status }, { status: 502 });
    const contentType = upstream.headers.get("content-type") || "";
    if (!contentType.startsWith("image/")) return NextResponse.json({ erro: "A origem não devolveu uma imagem." }, { status: 415 });
    const bytes = await upstream.arrayBuffer();
    if (bytes.byteLength > 15 * 1024 * 1024) return NextResponse.json({ erro: "A imagem excede 15 MB." }, { status: 413 });
    return new NextResponse(bytes, { headers: { "Content-Type": contentType, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Não foi possível carregar a imagem remota." }, { status: 502 });
  }
}