import { NextRequest } from "next/server";
import { handle } from "@/lib/api";
import { identify } from "@/lib/registry";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { enp?: string; dt?: string };
  return handle(request, (user) => identify(user, (body.enp ?? "").trim(), (body.dt ?? "").trim()));
}
