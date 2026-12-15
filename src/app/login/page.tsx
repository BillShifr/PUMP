"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"loading" | "setup" | "login">("loading");
  const [login, setLogin] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/setup")
      .then((response) => response.json())
      .then((body: { needsSetup?: boolean }) => {
        if (!cancelled) setMode(body.needsSetup ? "setup" : "login");
      })
      .catch(() => {
        if (!cancelled) setMode("login");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (mode === "setup" && password !== again) {
      setError("Пароли не совпадают.");
      return;
    }
    setPending(true);
    const response = await fetch(mode === "setup" ? "/api/auth/setup" : "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        mode === "setup" ? { login, password, fullName } : { login, password },
      ),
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
          <CardTitle>{mode === "setup" ? "Создайте администратора" : "Вход в реестр"}</CardTitle>
          <CardDescription>
            Это своя учётная запись поликлиники. ПТУЗ и логины «Атлантико» сюда не подходят: ими сервер
            ходит в ФЕРЗЛ, а сотрудники их не видят.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {mode === "loading" ? (
            <p className="text-sm text-muted-foreground">Проверяем, есть ли администратор…</p>
          ) : (
            <form className="space-y-3" onSubmit={onSubmit}>
              {mode === "setup" ? (
                <div className="space-y-1.5">
                  <Label htmlFor="fullName">ФИО</Label>
                  <Input id="fullName" value={fullName} onChange={(event) => setFullName(event.target.value)} autoComplete="name" />
                </div>
              ) : null}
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
                  autoComplete={mode === "setup" ? "new-password" : "current-password"}
                />
              </div>
              {mode === "setup" ? (
                <div className="space-y-1.5">
                  <Label htmlFor="again">Пароль ещё раз</Label>
                  <Input
                    id="again"
                    type="password"
                    value={again}
                    onChange={(event) => setAgain(event.target.value)}
                    autoComplete="new-password"
                  />
                </div>
              ) : null}
              {error ? <p className="text-sm text-destructive">{error}</p> : null}
              <Button type="submit" disabled={pending}>
                {pending ? "Сохраняем…" : mode === "setup" ? "Создать и войти" : "Войти"}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
