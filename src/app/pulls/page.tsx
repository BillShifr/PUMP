"use client";

import { FormEvent, useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AREA_TYPES } from "@/lib/domain";

type Pull = {
  id: string;
  status: string;
  dt: string;
  mode: string;
  rowCount: number;
  personCount: number;
  error: string | null;
  createdAt: string;
};

export default function PullsPage() {
  return (
    <Shell>
      <Pulls />
    </Shell>
  );
}

function Pulls() {
  const [dt, setDt] = useState("2026-12-01");
  const [areaType, setAreaType] = useState("");
  const [okato, setOkato] = useState("");
  const [okatoOp, setOkatoOp] = useState<"eq" | "ne">("eq");
  const [items, setItems] = useState<Pull[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [probe, setProbe] = useState("");

  async function refresh() {
    const response = await fetch("/api/pulls");
    const body = await response.json();
    if (response.ok) setItems(body);
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/pulls")
      .then((response) => response.json())
      .then((body) => {
        if (!cancelled && Array.isArray(body)) setItems(body);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    const criteria = [];
    if (areaType) criteria.push({ field: "area_type", op: "eq", value: areaType });
    if (okato) criteria.push({ field: "smo_okato", op: okatoOp, value: okato });
    const response = await fetch("/api/pulls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dt, criteria }),
    });
    const body = await response.json();
    setPending(false);
    if (!response.ok) {
      setError(body.error);
      return;
    }
    await refresh();
  }

  async function poll(id: string) {
    setError("");
    const response = await fetch(`/api/pulls/${id}/poll`, { method: "POST" });
    const body = await response.json();
    if (!response.ok) setError(body.error);
    await refresh();
  }

  async function checkNetwork() {
    setProbe("Проверяем маршруты, без пароля ПТУЗ…");
    const response = await fetch("/api/integration/probe", { method: "POST" });
    const body = await response.json();
    if (!response.ok) {
      setProbe(body.error);
      return;
    }
    setProbe(
      body.results
        .map((item: { host: string; ok: boolean; error?: string; ms: number }) =>
          item.ok ? `${item.host}: открыт, ${item.ms} мс` : `${item.host}: ${item.error}`,
        )
        .join(" · "),
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-medium">Выгрузка витрины</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Метод getViewDataAttachStart, затем getViewDataAttachPoll. В dt ставят первое число месяца,
          следующего за нужным: сведения за ноябрь запрашивают датой 2026-12-01. Одинаковые поля
          критериев объединяются через «или», разные — через «и».
        </p>
      </div>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
        <div className="space-y-1.5">
          <Label htmlFor="dt">Дата витрины dt</Label>
          <Input id="dt" value={dt} onChange={(event) => setDt(event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="profile">Профиль, area_type</Label>
          <select
            id="profile"
            className="h-8 w-full rounded-lg border bg-transparent px-2 text-sm"
            value={areaType}
            onChange={(event) => setAreaType(event.target.value)}
          >
            <option value="">Не фильтровать</option>
            {Object.entries(AREA_TYPES).map(([code, label]) => (
              <option key={code} value={code}>
                {code} · {label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="okato">ОКАТО СМО</Label>
          <Input id="okato" value={okato} onChange={(event) => setOkato(event.target.value)} placeholder="65000" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="op">Сравнение ОКАТО</Label>
          <select
            id="op"
            className="h-8 w-full rounded-lg border bg-transparent px-2 text-sm"
            value={okatoOp}
            onChange={(event) => setOkatoOp(event.target.value as "eq" | "ne")}
          >
            <option value="eq">Равно — застрахованы на этой территории</option>
            <option value="ne">Не равно — застрахованы на чужой территории</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Запрашиваем…" : "Забрать витрину"}
          </Button>
          <Button type="button" variant="outline" onClick={checkNetwork}>
            Проверить сеть ViPNet
          </Button>
        </div>
      </form>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {probe ? <p className="text-sm text-muted-foreground">{probe}</p> : null}
      <ul className="space-y-2 text-sm">
        {items.map((item) => (
          <li key={item.id} className="rounded-lg border px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{item.dt?.slice(0, 10)}</span>
              <span>{statusLabel(item.status)}</span>
              <span className="text-muted-foreground">{item.mode}</span>
              <span>
                {item.rowCount} прикреплений · {item.personCount} карточек
              </span>
              {item.status === "processing" ? (
                <Button size="sm" variant="outline" onClick={() => poll(item.id)}>
                  Забрать результат
                </Button>
              ) : null}
            </div>
            {item.error ? <p className="mt-1 text-destructive">{item.error}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function statusLabel(status: string): string {
  if (status === "completed") return "готово";
  if (status === "processing") return "ждём ФЕРЗЛ";
  if (status === "error") return "ошибка";
  return status;
}
