import {getActiveUserId} from "@/lib/accountAuth";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import type { Collection } from "mongodb";
import { connectMongoDB } from "@/lib/mongodb";
import { parseSpotifyLink } from "@/lib/spotifyLink";

export const runtime = "nodejs";
type Player = { _id: string; url: string };
const collection = () => mongoose.connection.collection("spotifyplayers") as unknown as Collection<Player>;

const identify=getActiveUserId;
const fail = (message: string, status: number) => NextResponse.json({ message }, { status });
export async function GET() {
  const id = await identify();
  if (!id) return fail("Unauthorized", 401);
  try {
    await connectMongoDB();
    const player = await collection().findOne({ _id: id });
    return NextResponse.json({ url: parseSpotifyLink(player?.url)?.url ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch { return fail("Could not load Spotify player.", 500); }
}
export async function POST(request: Request) {
  const id = await identify();
  if (!id) return fail("Unauthorized", 401);
  // JSON-only, same-origin writes; never resolve or fetch arbitrary URLs on the backend.
  if (!request.headers.get("content-type")?.includes("application/json")) return fail("Invalid request.", 415);
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const incoming = new URL(origin);
      // Next can normalize localhost to its bound address; HTTP Host is what the browser used.
      const host = request.headers.get("host") ?? new URL(request.url).host;
      if (!["http:", "https:"].includes(incoming.protocol) || incoming.host !== host) return fail("Invalid origin.", 403);
    } catch { return fail("Invalid origin.", 403); }
  }
  try {
    const body = await request.json() as { url?: unknown } | null;
    if (!body || typeof body !== "object") return fail("Invalid request.", 400);
    const selection = parseSpotifyLink(body.url);
    if (body.url !== null && !selection) return fail("Paste a Spotify song, artist, album or playlist link.", 400);
    await connectMongoDB();
    if (selection) {
      await collection().updateOne({ _id: id }, { $set: { url: selection.url } }, { upsert: true });
    } else {
      await collection().deleteOne({ _id: id });
    }
    return NextResponse.json({ url: selection?.url ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch { return fail("Could not save Spotify player.", 500); }
}
