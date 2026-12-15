import { NextRequest } from "next/server";
import { handle } from "@/lib/api";

export async function GET(request: NextRequest) {
  return handle(request, async (user) => ({ user }));
}
