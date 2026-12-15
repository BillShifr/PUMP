import { NextRequest } from "next/server";
import { handle } from "@/lib/api";
import { listInsured } from "@/lib/registry";

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q") ?? "";
  const limit = Math.min(Number(request.nextUrl.searchParams.get("limit") ?? 50), 200);
  const offset = Math.max(Number(request.nextUrl.searchParams.get("offset") ?? 0), 0);
  return handle(request, (user) => listInsured(user, q, limit, offset));
}
