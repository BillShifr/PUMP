"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

export type CurrentUser = {
  id: string;
  login: string;
  fullName: string;
  role: "admin" | "operator" | "viewer";
};

const LINKS = [
  { href: "/", label: "Обзор" },
  { href: "/insured", label: "Застрахованные" },
  { href: "/attached", label: "Прикреплённые" },
  { href: "/pulls", label: "Выгрузка" },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<CurrentUser | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me")
      .then(async (response) => {
        if (!response.ok) {
          router.replace("/login");
          return;
        }
        const body = (await response.json()) as { user: CurrentUser };
        if (!cancelled) setUser(body.user);
      })
      .catch(() => router.replace("/login"));
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  if (!user) {
    return (
      <main className="mx-auto flex min-h-full max-w-5xl items-center px-4 py-16 text-sm text-muted-foreground">
        Проверяем сессию…
      </main>
    );
  }

  const links = user.role === "admin" ? [...LINKS, { href: "/users", label: "Сотрудники" }] : LINKS;

  return (
    <div className="min-h-full bg-background">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <div className="mr-2">
            <div className="text-sm font-medium">Реестр ФЕРЗЛ</div>
            <div className="text-xs text-muted-foreground">поликлиника, учебный контур</div>
          </div>
          <nav className="flex flex-wrap gap-1">
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={`rounded-lg px-2.5 py-1.5 text-sm ${
                  pathname === link.href ? "bg-muted font-medium" : "text-muted-foreground"
                }`}
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">
              {user.fullName}
              <span className="ml-1">· {roleLabel(user.role)}</span>
            </span>
            <Button variant="outline" size="sm" onClick={logout}>
              Выйти
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}

function roleLabel(role: CurrentUser["role"]): string {
  if (role === "admin") return "администратор";
  if (role === "operator") return "регистратура";
  return "просмотр";
}
