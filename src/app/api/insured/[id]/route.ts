import { NextRequest } from "next/server";
import { handle } from "@/lib/api";
import { getInsured } from "@/lib/registry";
import { HttpError } from "@/lib/guard";

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(request, async (user) => {
    const card = await getInsured(user, id);
    if (!card) throw new HttpError(404, "Застрахованный не найден.");
    return card;
  });
}
