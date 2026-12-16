import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { NextRequest } from "next/server";
import { sessionCookie } from "@/lib/api";
import { periodBefore } from "@/lib/domain";
import { ensureDb } from "@/lib/db";
import { showcaseCsvPath, showcaseZipPath } from "@/lib/ferzl/files";
import { rejectCrossSite } from "@/lib/guard";
import { pullById, userFromToken } from "@/lib/registry";

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  await ensureDb();
  const user = await userFromToken(sessionCookie(request));
  if (!user) return Response.json({ error: "Нужно войти." }, { status: 401 });
  const { id } = await ctx.params;
  const pull = await pullById(user, id);
  if (!pull) return Response.json({ error: "Выгрузка не найдена." }, { status: 404 });
  const kind = new URL(request.url).searchParams.get("kind") === "zip" ? "zip" : "csv";
  if (kind === "zip" && !pull.hasZip) return Response.json({ error: "Архива ещё нет." }, { status: 404 });
  if (kind === "csv" && !pull.hasCsv) return Response.json({ error: "CSV ещё нет." }, { status: 404 });
  const dt = typeof pull.dt === "string" ? pull.dt.slice(0, 10) : "";
  const period = /^\d{4}-\d{2}-01$/.test(dt) ? periodBefore(dt) : id;
  const stream = createReadStream(kind === "zip" ? showcaseZipPath(id) : showcaseCsvPath(id));
  return new Response(Readable.toWeb(stream) as ReadableStream, {
    headers: {
      "Content-Type": kind === "zip" ? "application/zip" : "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="vitrina-${period}.${kind}"`,
    },
  });
}
