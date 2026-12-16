"use client";

import { FormEvent, useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AREA_TYPES, ATTACH_METHODS, periodBefore, SHOWCASE_SLICES, showcaseCriteria, snapshotForMonth, type ShowcaseSlice } from "@/lib/domain";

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

type Pd20 = {
  connected: boolean;
  configured?: boolean;
  login: string;
  expiresAt: string | null;
  tokenUrl: string;
  soapHost: string;
  error?: string;
};

type Overview = {
  organization: { name: string; moCode: string };
  insured: number;
  attached: number;
  integration: {
    mode: string;
    contour: string;
    ptuzConfigured: boolean;
    clientConfigured: boolean;
    pd20?: Pd20;
  };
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
  const [month, setMonth] = useState("2026-10");
  const [territory, setTerritory] = useState("71100");
  const [slice, setSlice] = useState<ShowcaseSlice>("own-mo");
  const [moCode, setMoCode] = useState("");
  const [smoCode, setSmoCode] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [scope, setScope] = useState<"all" | string>("all");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [tokenNote, setTokenNote] = useState("");
  const [tokenError, setTokenError] = useState("");
  const [tokenPending, setTokenPending] = useState(false);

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

  async function refreshOverview() {
    const summary = await fetch("/api/overview").then((item) => item.json());
    if (summary.organization) setOverview(summary);
  }

  async function connect(event: FormEvent) {
    event.preventDefault();
    setTokenPending(true);
    setTokenError("");
    setTokenNote("");
    const response = await fetch("/api/integration/pd20", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        overview?.integration.pd20?.configured
          ? { retry: true }
          : { clientId, clientSecret, username, password },
      ),
    });
    const body = await response.json();
    setPassword("");
    setClientSecret("");
    setTokenPending(false);
    if (!response.ok) {
      setTokenError(body.error ?? "PD20 не ответил.");
      return;
    }
    const minutes = Math.max(1, Math.round(body.expiresIn / 60));
    setTokenNote(`PD20 выдал токен для ${body.login}. Действует около ${minutes} мин. Пароль в базу не записан.`);
    await refreshOverview();
  }

  async function disconnect() {
    setTokenError("");
    await fetch("/api/integration/pd20", { method: "DELETE" });
    setTokenNote("Токен PD20 сброшен. Поля снова пустые.");
    await refreshOverview();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    let dt: string;
    try {
      dt = snapshotForMonth(month);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Месяц указан неверно.");
      return;
    }
    setPending(true);
    const criteria = showcaseCriteria(slice, territory, moCode, smoCode);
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
      setError("ФЕРЗЛ собирает файл. Это не отказ. На странице «Выгрузка» результат запрашивается сам, повторно «Стянуть» не нужно.");
      return;
    }
    setScope(body.id);
    setNote(
      `Эта выгрузка: ${body.rowCount} ${plural(body.rowCount, "прикрепление", "прикрепления", "прикреплений")}, карточек ${body.personCount}.`,
    );
    await refreshOverview();
    await loadRows(body.id);
  }

  async function showAll() {
    setScope("all");
    setNote("Показан весь сохранённый массив.");
    await loadRows();
  }

  const pd20 = overview?.integration.pd20;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-medium">{overview?.organization.name ?? "Витрина прикрепления"}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Токен запрашивается у промышленного PD20, не у тестового PD15. Карточка и витрина идут на {pd20?.soapHost ?? "client-iam.prod.pd20.foms.gtp"}.
          Сейчас {pd20?.connected ? `токен PD20 уже есть для ${pd20.login}` : pd20?.configured ? `учётка со старта принята (${pd20.login}), токен ещё не получен` : "учётка со старта не задана"}.
          В массиве {overview?.attached ?? total} прикреплений и {overview?.insured ?? "…"} карточек.
        </p>
      </div>
      <form className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2" autoComplete="off" onSubmit={connect}>
        <div className="sm:col-span-2">
          <h2 className="text-base font-medium">Токен PD20</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Логин и пароль из окна запуска остаются в памяти процесса. Повторно их вводить не нужно: если порт 443 не открылся, нажмите повтор.
          </p>
        </div>
        {pd20?.connected ? (
          <p className="text-sm sm:col-span-2">
            Токен для {pd20.login} действует
            {pd20.expiresAt ? ` до ${new Date(pd20.expiresAt).toLocaleString("ru-RU")}` : ""}.
          </p>
        ) : pd20?.configured ? (
          <p className="text-sm sm:col-span-2">
            Учётка со старта принята: {pd20.login}. Секрет повторно не спрашивается.
          </p>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="client-id">Client ID</Label>
              <Input id="client-id" name="ferzl-client-id" autoComplete="off" value={clientId} onChange={(event) => setClientId(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="client-secret">Client Secret</Label>
              <Input id="client-secret" name="ferzl-client-secret" type="password" autoComplete="new-password" value={clientSecret} onChange={(event) => setClientSecret(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ptuz-login">Логин ПТУЗ</Label>
              <Input id="ptuz-login" name="ferzl-username" autoComplete="off" value={username} onChange={(event) => setUsername(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ptuz-password">Пароль ПТУЗ</Label>
              <Input id="ptuz-password" name="ferzl-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
            </div>
          </>
        )}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          {pd20?.connected ? null : (
            <Button type="submit" disabled={tokenPending}>
              {tokenPending ? "Запрашиваем токен…" : pd20?.configured ? "Повторить получение токена" : "Получить токен PD20"}
            </Button>
          )}
          {pd20?.connected ? (
            <Button type="button" variant="outline" onClick={disconnect}>
              Сбросить токен
            </Button>
          ) : null}
        </div>
        {tokenNote ? <p className="text-sm text-muted-foreground sm:col-span-2">{tokenNote}</p> : null}
        {pd20?.error ? <p className="text-sm text-destructive sm:col-span-2">{pd20.error}</p> : null}
        {tokenError ? <p className="text-sm text-destructive sm:col-span-2">{tokenError}</p> : null}
      </form>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
        <div className="space-y-1.5">
          <Label htmlFor="month">Сведения за месяц</Label>
          <Input id="month" value={month} onChange={(event) => setMonth(event.target.value)} placeholder="2026-10" />
          <p className="text-xs text-muted-foreground">
            {(() => {
              try {
                const dt = snapshotForMonth(month);
                return `В ФЕРЗЛ уйдёт ${dt}. В файле период ${periodBefore(dt)}.`;
              } catch {
                return "Месяц в виде 2026-10.";
              }
            })()}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="territory">ОКАТО территории</Label>
          <Input id="territory" value={territory} onChange={(event) => setTerritory(event.target.value)} />
          <p className="text-xs text-muted-foreground">Для ХМАО 71100. Код МО и код СМО сюда не подходят.</p>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="slice">Срез</Label>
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
