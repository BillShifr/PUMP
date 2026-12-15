"use client";

import { FormEvent, useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type UserRow = {
  id: string;
  login: string;
  full_name: string;
  role: string;
  active: boolean;
};

export default function UsersPage() {
  return (
    <Shell>
      <Users />
    </Shell>
  );
}

function Users() {
  const [items, setItems] = useState<UserRow[]>([]);
  const [error, setError] = useState("");
  const [login, setLogin] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("operator");

  async function load() {
    const response = await fetch("/api/users");
    const body = await response.json();
    if (!response.ok) {
      setError(body.error);
      return;
    }
    setItems(body);
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/users")
      .then(async (response) => {
        const body = await response.json();
        if (cancelled) return;
        if (!response.ok) setError(body.error);
        else setItems(body);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    setError("");
    const response = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login, fullName, password, role }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error);
      return;
    }
    setLogin("");
    setFullName("");
    setPassword("");
    await load();
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-medium">Сотрудники</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Эти логины не связаны с ПТУЗ и с «Атлантико». Регистратура может забирать витрину, просмотр —
          только читать массивы.
        </p>
      </div>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={create}>
        <div className="space-y-1.5">
          <Label htmlFor="fullName">ФИО</Label>
          <Input id="fullName" value={fullName} onChange={(event) => setFullName(event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="login">Логин</Label>
          <Input id="login" value={login} onChange={(event) => setLogin(event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password">Пароль</Label>
          <Input
            id="password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="role">Роль</Label>
          <select
            id="role"
            className="h-8 w-full rounded-lg border bg-transparent px-2 text-sm"
            value={role}
            onChange={(event) => setRole(event.target.value)}
          >
            <option value="operator">Регистратура</option>
            <option value="viewer">Просмотр</option>
            <option value="admin">Администратор</option>
          </select>
        </div>
        <Button type="submit">Добавить</Button>
      </form>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <ul className="space-y-2 text-sm">
        {items.map((item) => (
          <li key={item.id} className="rounded-lg border px-3 py-2">
            {item.full_name} · {item.login} · {item.role}
            {item.active ? "" : " · отключён"}
          </li>
        ))}
      </ul>
    </div>
  );
}
