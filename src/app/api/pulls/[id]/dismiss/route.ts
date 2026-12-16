import { NextRequest } from "next/server";
import { handle } from "@/lib/api";
import { dismissPull } from "@/lib/registry";

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(request, (user) => dismissPull(user, id));
}
