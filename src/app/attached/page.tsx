"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AREA_TYPES, ATTACH_METHODS, formatDateRu, labelOf } from "@/lib/domain";

type Row = {
  id: string;
  enp: string;
  periodDate: string | null;
  smoName: string | null;
  smoOkato: string | null;
  age: number | null;
  areaType: string | null;
  attachMethod: string | null;
  attachStatus: string | null;
  depKind: string | null;
  dateBegin: string | null;
  dateEnd: string | null;
};

export default function AttachedPage() {
  return (
    <Shell>
      <AttachedList />
    </Shell>
  );
}

function AttachedList() {
  const [q, setQ] = useState("");
  const [areaType, setAreaType] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");

  async function load(nextQ = q, nextArea = areaType) {
    const params = new URLSearchParams();
    if (nextQ) params.set("q", nextQ);
    if (nextArea) params.set("areaType", nextArea);
    const response = await fetch(`/api/attached?${params}`);
    const body = await response.json();
    if (!response.ok) {
      setError(body.error);
      return;
    }
    setRows(body.items);
    setTotal(body.total);
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/attached")
      .then((response) => response.json())
      .then((body) => {
        if (cancelled) return;
        setRows(body.items ?? []);
        setTotal(body.total ?? 0);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-medium">Прикреплённые</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {total} строк витрины getViewDataAttach. Одна персона может быть несколько раз: терапия, стоматология,
          ФАП — разные профили.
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
          placeholder="ЕНП, СМО или отделение"
          value={q}
          onChange={(event) => setQ(event.target.value)}
        />
        <select
          className="h-8 rounded-lg border bg-transparent px-2 text-sm"
          value={areaType}
          onChange={(event) => setAreaType(event.target.value)}
        >
          <option value="">Все профили</option>
          {Object.entries(AREA_TYPES).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
        <Button type="submit" variant="outline">
          Отобрать
        </Button>
      </form>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Период</TableHead>
            <TableHead>ЕНП</TableHead>
            <TableHead>Профиль</TableHead>
            <TableHead>Способ</TableHead>
            <TableHead>СМО</TableHead>
            <TableHead>Возраст</TableHead>
            <TableHead>Статус</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell>{formatDateRu(row.periodDate)}</TableCell>
              <TableCell>{row.enp}</TableCell>
              <TableCell>
                {labelOf(AREA_TYPES, row.areaType)}
                <div className="text-xs text-muted-foreground">{row.depKind}</div>
              </TableCell>
              <TableCell>{labelOf(ATTACH_METHODS, row.attachMethod)}</TableCell>
              <TableCell>
                {row.smoName}
                <div className="text-xs text-muted-foreground">{row.smoOkato}</div>
              </TableCell>
              <TableCell>{row.age ?? "—"}</TableCell>
              <TableCell>
                {row.attachStatus}
                <div className="text-xs text-muted-foreground">
                  {formatDateRu(row.dateBegin)} — {formatDateRu(row.dateEnd)}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">В витрине нет строк с таким отбором.</p>
      ) : null}
    </div>
  );
}
