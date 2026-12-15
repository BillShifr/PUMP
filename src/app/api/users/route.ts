import { NextRequest } from "next/server";
import { handle } from "@/lib/api";
import { createUser, listUsers } from "@/lib/registry";

export async function GET(request: NextRequest) {
  return handle(request, (user) => listUsers(user));
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    login?: string;
    password?: string;
    fullName?: string;
    role?: string;
  };
  return handle(request, (user) =>
    createUser(user, {
      login: body.login ?? "",
      password: body.password ?? "",
      fullName: body.fullName ?? "",
      role: body.role ?? "",
    }),
  );
}
