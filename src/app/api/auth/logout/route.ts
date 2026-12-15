import { NextRequest, NextResponse } from "next/server";
import { clearSession, handle, sessionCookie } from "@/lib/api";
import { logout } from "@/lib/registry";

export async function POST(request: NextRequest) {
  const response = await handle(request, async () => {
    await logout(sessionCookie(request));
    return { ok: true };
  });
  if (response.ok) return clearSession(NextResponse.json({ ok: true }));
  return response;
}
