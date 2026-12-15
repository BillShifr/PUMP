import { NextRequest, NextResponse } from "next/server";
import { appConfig } from "@/lib/config";
import { HttpError, rejectCrossSite } from "@/lib/guard";
import { ensureDb } from "@/lib/db";
import { login } from "@/lib/registry";
import { withSession } from "@/lib/api";

export async function POST(request: NextRequest) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  try {
    await ensureDb();
    const body = (await request.json()) as { login?: string; password?: string };
    const result = await login(body.login ?? "", body.password ?? "");
    return withSession(
      NextResponse.json({ user: result.user }),
      result.token,
      appConfig().cookieSecure,
    );
  } catch (error) {
    if (error instanceof HttpError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error(error);
    return Response.json({ error: "Внутренняя ошибка сервера." }, { status: 500 });
  }
}
