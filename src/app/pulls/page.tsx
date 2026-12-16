"use client";

import { FormEvent, useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SHOWCASE_SLICES, showcaseCriteria, type ShowcaseSlice } from "@/lib/domain";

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
  const [territory, setTerritory] = useState("71100");
  const [slice, setSlice] = useState<ShowcaseSlice>("own-mo");
  const [moCode, setMoCode] = useState("");
  const [smoCode, setSmoCode] = useState("");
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

  useEffect(() => {
    const waiting = items.filter((item) => item.status === "processing");
    if (waiting.length === 0) return;
    const timer = setInterval(() => {
      for (const item of waiting) {
        void fetch(`/api/pulls/${item.id}/poll`, { method: "POST" }).then(() => refresh());
      }
    }, 20_000);
    return () => clearInterval(timer);
  }, [items]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    const criteria = showcaseCriteria(slice, territory, moCode, smoCode);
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
          ФЕРЗЛ принимает только ОКАТО территории ТФОМС. Для ХМАО это 71100. Код МО 810126 и код СМО 81008
          в запрос не ставятся: они отбираются из готового файла. Дата 2026-09-01 — это витрина на 1 сентября,
          сведения за август. Статус PROCESSING значит, что файл ещё собирается.
        </p>
      </div>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
        <div className="space-y-1.5">
          <Label htmlFor="dt">Дата витрины dt</Label>
          <Input id="dt" value={dt} onChange={(event) => setDt(event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="territory">ОКАТО территории</Label>
          <Input id="territory" value={territory} onChange={(event) => setTerritory(event.target.value)} placeholder="71100" />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="slice">Срез витрины</Label>
          <select
            id="slice"
            className="h-8 w-full rounded-lg border bg-transparent px-2 text-sm"
            value={slice}
            onChange={(event) => setSlice(event.target.value as ShowcaseSlice)}
          >
            {Object.entries(SHOWCASE_SLICES).map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mo">Оставить код МО</Label>
          <Input id="mo" value={moCode} onChange={(event) => setMoCode(event.target.value)} placeholder="810126" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="smo">Оставить код СМО</Label>
          <Input id="smo" value={smoCode} onChange={(event) => setSmoCode(event.target.value)} placeholder="81008" />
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
            {item.status === "processing" ? (
              <p className="mt-1 text-muted-foreground">ФЕРЗЛ собирает файл. Это не отказ. Страница сама спросит результат.</p>
            ) : item.error ? (
              <p className="mt-1 text-destructive">{item.error}</p>
            ) : null}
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
