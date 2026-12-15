import { NextRequest, NextResponse } from "next/server";
import { HttpError, rejectCrossSite } from "./guard";
import { ensureDb } from "./db";
import { userFromToken, type SessionUser } from "./registry";

const COOKIE = "ferzl_session";

export function sessionCookie(request: NextRequest): string | undefined {
  return request.cookies.get(COOKIE)?.value;
}

export function sessionIsSecure(request?: Request): boolean {
  if (process.env.FERZL_COOKIE_SECURE === "0") return false;
  if (process.env.FERZL_COOKIE_SECURE === "1") return true;
  const proto = request?.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (proto === "https") return true;
  return process.env.NODE_ENV === "production";
}

export function withSession(response: NextResponse, token: string, secure: boolean): NextResponse {
  response.cookies.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 60 * 60 * 12,
  });
  return response;
}

export function clearSession(response: NextResponse, secure = false): NextResponse {
  response.cookies.set(COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 0,
  });
  return response;
}

export async function handle(
  request: NextRequest,
  run: (user: SessionUser) => Promise<unknown>,
  options: { auth?: boolean } = {},
): Promise<Response> {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  try {
    await ensureDb();
    if (options.auth === false) {
      return Response.json(await run(null as unknown as SessionUser));
    }
    const user = await userFromToken(sessionCookie(request));
    if (!user) return Response.json({ error: "Нужно войти." }, { status: 401 });
    return Response.json(await run(user));
  } catch (error) {
    if (error instanceof HttpError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error(error);
    return Response.json({ error: "Внутренняя ошибка сервера." }, { status: 500 });
  }
}
