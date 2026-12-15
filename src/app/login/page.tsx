"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function LoginPage() {
  const router = useRouter();
  const [login, setLogin] = useState("registrar");
  const [password, setPassword] = useState("Klinika-Reg-1");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login, password }),
    });
    const body = (await response.json()) as { error?: string };
    setPending(false);
    if (!response.ok) {
      setError(body.error ?? "Не удалось войти.");
      return;
    }
    router.replace("/");
  }

  return (
    <main className="mx-auto flex min-h-full max-w-md flex-col justify-center px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle>Вход в реестр</CardTitle>
          <CardDescription>
            Это своя учётная запись поликлиники. ПТУЗ и логины «Атлантико» сюда не подходят: ими сервер
            ходит в ФЕРЗЛ, а сотрудники их не видят.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-3" onSubmit={onSubmit}>
            <div className="space-y-1.5">
              <Label htmlFor="login">Логин</Label>
              <Input id="login" value={login} onChange={(event) => setLogin(event.target.value)} autoComplete="username" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Пароль</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
              />
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" disabled={pending}>
              {pending ? "Входим…" : "Войти"}
            </Button>
          </form>
          <div className="mt-4 space-y-1 text-xs text-muted-foreground">
            <p>Учебные входы, пока нет боевых сотрудников:</p>
            <p>registrar / Klinika-Reg-1 — регистратура</p>
            <p>viewer / Klinika-View-1 — только просмотр</p>
            <p>admin / Klinika-Admin-1 — сотрудники и настройки</p>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
