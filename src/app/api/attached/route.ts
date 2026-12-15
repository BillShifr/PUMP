import { NextRequest } from "next/server";
import { handle } from "@/lib/api";
import { listAttached } from "@/lib/registry";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const limit = Math.min(Number(params.get("limit") ?? 50), 200);
  const offset = Math.max(Number(params.get("offset") ?? 0), 0);
  return handle(request, (user) =>
    listAttached(
      user,
      {
        q: params.get("q") ?? "",
        period: params.get("period") ?? "",
        areaType: params.get("areaType") ?? "",
        method: params.get("method") ?? "",
        pullId: params.get("pullId") ?? "",
      },
      limit,
      offset,
    ),
  );
}
