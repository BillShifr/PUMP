"use client";

import { FormEvent, useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { describeCriteria, SHOWCASE_SLICES, showcaseCriteria, type ShowcaseSlice } from "@/lib/domain";

type CriterionRow = { field: string; op: string; value: string };

type Pull = {
  id: string;
  status: string;
  dt: string;
  criteria: CriterionRow[] | null;
  mode: string;
  rowCount: number;
  personCount: number;
  error: string | null;
  createdAt: string;
  checkedAt: string | null;
  ferzlStatus: string | null;
  hasOpToken?: boolean;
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
  const [busyId, setBusyId] = useState("");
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
        void fetch(`/api/pulls/${item.id}/poll`, { method: "POST" }).finally(() => refresh());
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

  async function act(id: string, action: "poll" | "stop" | "resume" | "dismiss") {
    setBusyId(id);
    setError("");
    const response = await fetch(`/api/pulls/${id}/${action}`, { method: "POST" });
    const body = await response.json();
    if (!response.ok) setError(body.error ?? "Запрос не выполнился.");
    setBusyId("");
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
          <Button type="submit" disabled={pending || items.some((item) => item.status === "processing")}>
            {pending ? "Отправляем в ФЕРЗЛ…" : "Забрать витрину"}
          </Button>
          <Button type="button" variant="outline" onClick={checkNetwork}>
            Проверить сеть ViPNet
          </Button>
        </div>
      </form>
      {pending || busyId ? (
        <div className="flex items-center gap-3 rounded-lg border px-3 py-2 text-sm">
          <span className="inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />
          <span>{pending ? "Ждём ответ ФЕРЗЛ на запуск. Это может занять до минуты." : "Спрашиваем статус задания в ФЕРЗЛ."}</span>
        </div>
      ) : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {probe ? <p className="text-sm text-muted-foreground">{probe}</p> : null}
      {items.filter(isOpenJob).map((item) => (
        <JobCard key={item.id} item={item} busy={busyId === item.id} onAct={act} />
      ))}
      <ul className="space-y-2 text-sm">
        {items
          .filter((item) => !isOpenJob(item))
          .map((item) => (
            <li key={item.id} className="rounded-lg border px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{item.dt?.slice(0, 10)}</span>
                <span>{statusLabel(item.status)}</span>
                <span className="text-muted-foreground">{describeCriteria(asCriteria(item.criteria))}</span>
                <span>
                  {item.rowCount} прикреплений · {item.personCount} карточек
                </span>
                <Button size="sm" variant="ghost" disabled={busyId === item.id} onClick={() => act(item.id, "dismiss")}>
                  Убрать
                </Button>
              </div>
              {item.error ? <p className="mt-1 text-destructive">{item.error}</p> : null}
            </li>
          ))}
      </ul>
    </div>
  );
}

function JobCard({
  item,
  busy,
  onAct,
}: {
  item: Pull;
  busy: boolean;
  onAct: (id: string, action: "poll" | "stop" | "resume" | "dismiss") => void;
}) {
  const running = item.status === "processing" || Boolean(item.hasOpToken && item.status === "error");
  return (
    <section className="space-y-2 rounded-lg border px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        {running ? <span className="inline-block size-3 animate-pulse rounded-full bg-current" /> : null}
        <h2 className="text-base font-medium">
          {item.status === "processing" ? "Сейчас считается" : item.hasOpToken ? "Задание в ФЕРЗЛ ещё может идти" : "Опрос остановлен"}
        </h2>
        <span className="text-sm text-muted-foreground">{item.dt?.slice(0, 10)}</span>
      </div>
      <p className="text-sm">{describeCriteria(asCriteria(item.criteria))}</p>
      <p className="text-sm text-muted-foreground">
        Запущено {clock(item.createdAt)}, время Екатеринбурга. Последний ответ ФЕРЗЛ: {item.ferzlStatus || "ещё нет"}, проверка {clock(item.checkedAt)}.
      </p>
      <p className="text-sm text-muted-foreground">
        В описании сервиса ТФОМС нет метода отмены. Можно спросить статус или перестать спрашивать. Пока ФЕРЗЛ не закончит это задание, новое оно не примет.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={() => onAct(item.id, running ? "poll" : "resume")}>
          {busy ? "Спрашиваем…" : running ? "Спросить сейчас" : "Проверить снова"}
        </Button>
        {item.status === "processing" ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onAct(item.id, "stop")}>
            Прекратить опрос
          </Button>
        ) : (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onAct(item.id, "dismiss")}>
            Убрать из списка
          </Button>
        )}
      </div>
      {item.error ? <p className="text-sm text-muted-foreground">{item.error}</p> : null}
    </section>
  );
}

function asCriteria(value: CriterionRow[] | null): CriterionRow[] {
  return Array.isArray(value) ? value : [];
}

function clock(value: string | null | undefined): string {
  if (!value) return "ещё не было";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "ещё не было";
  return date.toLocaleString("ru-RU", {
    timeZone: "Asia/Yekaterinburg",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function isOpenJob(item: Pull): boolean {
  if (item.status === "processing" || item.status === "stopped") return true;
  return Boolean(item.hasOpToken) && item.status === "error";
}

function statusLabel(status: string): string {
  if (status === "completed") return "готово";
  if (status === "processing") return "ждём ФЕРЗЛ";
  if (status === "error") return "ошибка";
  return status;
}
