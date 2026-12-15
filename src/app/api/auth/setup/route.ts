import { NextRequest, NextResponse } from "next/server";
import { sessionIsSecure, withSession } from "@/lib/api";
import { ensureDb } from "@/lib/db";
import { HttpError, rejectCrossSite } from "@/lib/guard";
import { createFirstAdmin, needsSetup } from "@/lib/registry";

export async function GET() {
  await ensureDb();
  return Response.json({ needsSetup: await needsSetup() });
}

export async function POST(request: NextRequest) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  try {
    const body = (await request.json()) as { login?: string; password?: string; fullName?: string };
    const result = await createFirstAdmin({
      login: body.login ?? "",
      password: body.password ?? "",
      fullName: body.fullName ?? "",
    });
    return withSession(NextResponse.json({ user: result.user }), result.token, sessionIsSecure(request));
  } catch (error) {
    if (error instanceof HttpError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error(error);
    return Response.json({ error: "Внутренняя ошибка сервера." }, { status: 500 });
  }
}
