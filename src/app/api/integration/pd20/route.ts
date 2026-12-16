import { NextRequest } from "next/server";
import { handle } from "@/lib/api";
import { connectProd, forgetProd, pd20Status, retryStartup } from "@/lib/ferzl/client";
import { HttpError } from "@/lib/guard";
import { assertRole } from "@/lib/registry";

export async function GET(request: NextRequest) {
  return handle(request, async (user) => {
    assertRole(user, ["admin", "operator", "viewer"]);
    return pd20Status();
  });
}

export async function POST(request: NextRequest) {
  return handle(request, async (user) => {
    assertRole(user, ["admin", "operator"]);
    const body = (await request.json().catch(() => null)) as {
      retry?: unknown;
      clientId?: unknown;
      clientSecret?: unknown;
      username?: unknown;
      password?: unknown;
    } | null;
    if (!body) {
      throw new HttpError(400, "Нужен JSON с полями client_id, client_secret, логин и пароль.");
    }
    if (body.retry === true) return retryStartup();
    return connectProd({
      clientId: String(body.clientId ?? ""),
      clientSecret: String(body.clientSecret ?? ""),
      username: String(body.username ?? ""),
      password: String(body.password ?? ""),
    });
  });
}

export async function DELETE(request: NextRequest) {
  return handle(request, async (user) => {
    assertRole(user, ["admin", "operator"]);
    forgetProd();
    return pd20Status();
  });
}
