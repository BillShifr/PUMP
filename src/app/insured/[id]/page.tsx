"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import {
  AREA_TYPES,
  ATTACH_METHODS,
  formatDateRu,
  GENDERS,
  labelOf,
} from "@/lib/domain";

type CardResponse = {
  person: {
    enp: string;
    oip: string | null;
    surname: string | null;
    firstName: string | null;
    patronymic: string | null;
    birthDay: string | null;
    gender: string | null;
    deathDate: string | null;
    policyType: string | null;
    policyStatus: string | null;
    policyBegin: string | null;
    policyEnd: string | null;
    smoCode: string | null;
    smoName: string | null;
    smoOgrn: string | null;
    insuranceOkato: string | null;
    cardStatus: string;
    source: string;
  };
  attachments: Array<{
    id: string;
    source: string;
    periodDate: string | null;
    areaType: string | null;
    attachMethod: string | null;
    attachStatus: string | null;
    dateBegin: string | null;
    dateEnd: string | null;
    smoName: string | null;
    depKind: string | null;
  }>;
};

export default function InsuredCardPage() {
  return (
    <Shell>
      <CardView />
    </Shell>
  );
}

function CardView() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<CardResponse | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/insured/${params.id}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        setData(body);
      })
      .catch((reason: Error) => setError(reason.message));
  }, [params.id]);

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!data) return <p className="text-sm text-muted-foreground">Открываем карточку…</p>;
  const person = data.person;
  const name = [person.surname, person.firstName, person.patronymic].filter(Boolean).join(" ");

  return (
    <div className="space-y-4">
      <Link href="/insured" className="text-sm text-muted-foreground hover:underline">
        К списку
      </Link>
      <h1 className="text-2xl font-medium">{name || person.enp}</h1>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <Fact label="ЕНП" value={person.enp} />
        <Fact label="ОИП" value={person.oip || "—"} />
        <Fact label="Дата рождения" value={formatDateRu(person.birthDay)} />
        <Fact label="Пол" value={labelOf(GENDERS, person.gender)} />
        <Fact label="Дата смерти" value={formatDateRu(person.deathDate)} />
        <Fact label="Полис" value={`${person.policyType ?? "—"}, ${person.policyStatus ?? "—"}`} />
        <Fact
          label="Действие полиса"
          value={`${formatDateRu(person.policyBegin)} — ${formatDateRu(person.policyEnd)}`}
        />
        <Fact label="СМО" value={`${person.smoName ?? "—"} · ${person.smoCode ?? ""}`} />
        <Fact label="ОГРН СМО" value={person.smoOgrn || "—"} />
        <Fact label="ОКАТО страхования" value={person.insuranceOkato || "—"} />
        <Fact label="Источник" value={`${person.source}, ${person.cardStatus}`} />
      </dl>
      <h2 className="pt-2 text-lg font-medium">Прикрепления</h2>
      <ul className="space-y-2 text-sm">
        {data.attachments.map((item) => (
          <li key={item.id} className="rounded-lg border px-3 py-2">
            {labelOf(AREA_TYPES, item.areaType)} · {labelOf(ATTACH_METHODS, item.attachMethod)} ·{" "}
            {item.attachStatus ?? "статус не указан"}
            <div className="text-muted-foreground">
              {item.source === "showcase" ? `Витрина ${formatDateRu(item.periodDate)}` : "Текущее из getPersonData"}
              {" · "}
              {formatDateRu(item.dateBegin)} — {formatDateRu(item.dateEnd)}
              {item.depKind ? ` · ${item.depKind}` : ""}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
