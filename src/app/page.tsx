"use client";

import { FormEvent, useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AREA_TYPES, ATTACH_METHODS } from "@/lib/domain";

type Row = {
  id: string;
  enp: string;
  personName: string;
  smoName: string;
  smoOkato: string;
  areaType: string;
  attachMethod: string;
  dateBegin: string | null;
  attachStatus: string;
  periodDate: string | null;
};

type Overview = {
  organization: { name: string; moCode: string };
  insured: number;
  attached: number;
  integration: { mode: string; contour: string; ptuzConfigured: boolean; clientConfigured: boolean };
};

export default function HomePage() {
  return (
    <Shell>
      <Showcase />
    </Shell>
  );
}

function plural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function Showcase() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [dt, setDt] = useState("2026-12-01");
  const [areaType, setAreaType] = useState("");
  const [okato, setOkato] = useState("");
  const [okatoOp, setOkatoOp] = useState<"eq" | "ne">("eq");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [scope, setScope] = useState<"all" | string>("all");

  async function loadRows(pullId?: string) {
    const query = pullId ? `pullId=${encodeURIComponent(pullId)}&limit=100` : "limit=100";
    const response = await fetch(`/api/attached?${query}`);
    const body = await response.json();
    if (!response.ok) {
      setError(body.error ?? "Не удалось прочитать витрину.");
      return;
    }
    setRows(body.items);
    setTotal(body.total);
  }

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetch("/api/overview").then((response) => response.json()), fetch("/api/attached?limit=100").then((response) => response.json())])
      .then(([summary, attached]) => {
        if (cancelled) return;
        if (summary.organization) setOverview(summary);
        if (Array.isArray(attached.items)) {
          setRows(attached.items);
          setTotal(attached.total);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Не удалось открыть витрину.");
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
      setError(body.error ?? "Выгрузка не прошла.");
      return;
    }
    if (body.status === "processing") {
      setError("ФЕРЗЛ ещё считает витрину. Повторите «Стянуть» через несколько секунд.");
      return;
    }
    setScope(body.id);
    setNote(
      `Эта выгрузка: ${body.rowCount} ${plural(body.rowCount, "прикрепление", "прикрепления", "прикреплений")}, карточек ${body.personCount}.`,
    );
    const summary = await fetch("/api/overview").then((item) => item.json());
    if (summary.organization) setOverview(summary);
    await loadRows(body.id);
  }

  async function showAll() {
    setScope("all");
    setNote("Показан весь сохранённый массив.");
    await loadRows();
  }

  const live = overview?.integration.mode === "live";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-medium">{overview?.organization.name ?? "Витрина прикрепления"}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Помесячная витрина — отдельный метод МО. Уже работающий обмен другой: ТФОМС getPersonData по каждому ЕНП и дате случая, токен берётся телом password grant, без заголовка Basic. Карточка запрашивается в разделе «Застрахованные».
          Сейчас контур {live ? `боевой, ${overview?.integration.contour === "prod" ? "PD20" : "PD15"}` : "учебный: живой ФЕРЗЛ не вызывается"}.
          В массиве {overview?.attached ?? total} прикреплений и {overview?.insured ?? "…"} карточек.
        </p>
      </div>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
        <div className="space-y-1.5">
          <Label htmlFor="dt">Дата витрины</Label>
          <Input id="dt" value={dt} onChange={(event) => setDt(event.target.value)} />
          <p className="text-xs text-muted-foreground">Первое число следующего месяца. Ноябрь — это 2026-12-01.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="profile">Профиль</Label>
          <select
            id="profile"
            className="h-8 w-full rounded-lg border bg-transparent px-2 text-sm"
            value={areaType}
            onChange={(event) => setAreaType(event.target.value)}
          >
            <option value="">Все профили</option>
            {Object.entries(AREA_TYPES).map(([code, label]) => (
              <option key={code} value={code}>
                {code} · {label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="okato">ОКАТО страховой</Label>
          <Input id="okato" value={okato} onChange={(event) => setOkato(event.target.value)} placeholder="65000" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="op">Сравнение</Label>
          <select
            id="op"
            className="h-8 w-full rounded-lg border bg-transparent px-2 text-sm"
            value={okatoOp}
            onChange={(event) => setOkatoOp(event.target.value as "eq" | "ne")}
          >
            <option value="eq">Равно — своя территория</option>
            <option value="ne">Не равно — чужая территория</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Стягиваем…" : "Стянуть витрину"}
          </Button>
          {scope !== "all" ? (
            <Button type="button" variant="outline" onClick={showAll}>
              Весь массив
            </Button>
          ) : null}
        </div>
      </form>
      {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b bg-muted/40 text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Человек</th>
              <th className="px-3 py-2 font-medium">ЕНП</th>
              <th className="px-3 py-2 font-medium">Профиль</th>
              <th className="px-3 py-2 font-medium">Способ</th>
              <th className="px-3 py-2 font-medium">СМО</th>
              <th className="px-3 py-2 font-medium">Статус</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b last:border-0">
                <td className="px-3 py-2">{row.personName || "карточка ещё не добрана"}</td>
                <td className="px-3 py-2 font-mono text-xs">{row.enp}</td>
                <td className="px-3 py-2">{AREA_TYPES[row.areaType] ?? row.areaType}</td>
                <td className="px-3 py-2">{ATTACH_METHODS[row.attachMethod] ?? row.attachMethod}</td>
                <td className="px-3 py-2">{row.smoName}</td>
                <td className="px-3 py-2">{row.attachStatus}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="px-3 py-4 text-sm text-muted-foreground">Витрина пустая.</p> : null}
      </div>
    </div>
  );
}
