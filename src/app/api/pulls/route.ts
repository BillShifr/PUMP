import { NextRequest } from "next/server";
import { handle } from "@/lib/api";
import { listPulls, startPull } from "@/lib/registry";

export async function GET(request: NextRequest) {
  return handle(request, (user) => listPulls(user));
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    dt?: string;
    criteria?: unknown;
  };
  return handle(request, (user) => startPull(user, body.dt ?? "", body.criteria ?? []));
}
