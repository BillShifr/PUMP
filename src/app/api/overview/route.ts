import { NextRequest } from "next/server";
import { handle } from "@/lib/api";
import { overview } from "@/lib/registry";

export async function GET(request: NextRequest) {
  return handle(request, (user) => overview(user));
}
