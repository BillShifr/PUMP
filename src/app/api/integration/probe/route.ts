import { NextRequest } from "next/server";
import { handle } from "@/lib/api";
import { assertRole, probeNetwork } from "@/lib/registry";

export async function POST(request: NextRequest) {
  return handle(request, async (user) => {
    assertRole(user, ["admin", "operator"]);
    return probeNetwork();
  });
}
