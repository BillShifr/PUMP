"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateRu, GENDERS, labelOf } from "@/lib/domain";

type Person = {
  id: string;
  enp: string;
  surname: string | null;
  firstName: string | null;
  patronymic: string | null;
  birthDay: string | null;
  gender: string | null;
  smoName: string | null;
  policyStatus: string | null;
  cardStatus: string;
};

export default function InsuredPage() {
  return (
    <Shell>
      <InsuredList />
    </Shell>
  );
}

function InsuredList() {
  const [q, setQ] = useState("");
  const [enp, setEnp] = useState("");
  const [dt, setDt] = useState(() => new Date().toISOString().slice(0, 10));
  const [items, setItems] = useState<Person[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load(search = q) {
    const response = await fetch(`/api/insured?q=${encodeURIComponent(search)}`);
    const body = await response.json();
    if (!response.ok) {
      setError(body.error);
      return;
    }
    setItems(body.items);
    setTotal(body.total);
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/insured")
      .then((response) => response.json())
      .then((body) => {
        if (cancelled) return;
        setItems(body.items ?? []);
        setTotal(body.total ?? 0);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function identify(event: FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    const response = await fetch("/api/insured/identify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enp, dt }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error);
      return;
    }
    setMessage("Карточка обновлена из getPersonData.");
    setEnp("");
    await load();
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-medium">Застрахованные</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {total} карточек. Рабочий обмен — getPersonData ТФОМС по ЕНП и дате случая. Из ответа
          берётся прикрепление со статусом ДПП, в первую очередь терапевтическое.
        </p>
      </div>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          load();
        }}
      >
        <Input
          className="max-w-xs"
          placeholder="ФИО, ЕНП или ОИП"
          value={q}
          onChange={(event) => setQ(event.target.value)}
        />
        <Button type="submit" variant="outline">
          Найти
        </Button>
      </form>
      <form className="flex flex-wrap items-center gap-2" onSubmit={identify}>
        <Input className="max-w-[11rem]" type="date" value={dt} onChange={(event) => setDt(event.target.value)} />
        <Input
          className="max-w-xs"
          inputMode="numeric"
          placeholder="ЕНП, 16 цифр"
          value={enp}
          onChange={(event) => setEnp(event.target.value)}
        />
        <Button type="submit">Идентифицировать</Button>
      </form>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Человек</TableHead>
            <TableHead>ЕНП</TableHead>
            <TableHead>Рождение</TableHead>
            <TableHead>Пол</TableHead>
            <TableHead>СМО</TableHead>
            <TableHead>Полис</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((person) => (
            <TableRow key={person.id}>
              <TableCell>
                <Link className="underline-offset-2 hover:underline" href={`/insured/${person.id}`}>
                  {[person.surname, person.firstName, person.patronymic].filter(Boolean).join(" ") ||
                    "Карточка без ФИО"}
                </Link>
                <div className="text-xs text-muted-foreground">{person.cardStatus}</div>
              </TableCell>
              <TableCell>{person.enp}</TableCell>
              <TableCell>{formatDateRu(person.birthDay)}</TableCell>
              <TableCell>{labelOf(GENDERS, person.gender)}</TableCell>
              <TableCell>{person.smoName ?? "—"}</TableCell>
              <TableCell>{person.policyStatus ?? "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">По этому запросу карточек нет.</p>
      ) : null}
    </div>
  );
}
