export const AREA_TYPES: Record<string, string> = {
  "1": "Терапевтический",
  "2": "Акушерско-гинекологический",
  "3": "Стоматологический",
  "4": "СМП",
  "5": "ФАП",
};

export const ATTACH_METHODS: Record<string, string> = {
  "1": "По территориальному признаку",
  "2": "По личному заявлению",
  "3": "По электронному заявлению",
  "4": "По распоряжению органов здравоохранения",
};

export const FUNDING_TYPES: Record<string, string> = {
  "1": "С подушевым финансированием",
  "2": "Без подушевого финансирования",
};

export const GENDERS: Record<string, string> = {
  "0": "Неизвестен",
  "1": "Мужской",
  "2": "Женский",
};

export const CRITERIA_FIELDS = [
  "smo_okato",
  "mo_okato",
  "mo_code",
  "smo",
  "mo_f_id",
  "mo_dep_id",
  "area_type",
  "attach_method",
  "area_id",
] as const;

export const SHOWCASE_SLICES = {
  "own-insured": "Свои застрахованные",
  "own-mo": "Прикрепления к своим МО",
  "own-both": "Свои застрахованные в своих МО",
  "own-away": "Свои застрахованные в чужих МО",
  "foreign-here": "Чужие застрахованные в своих МО",
} as const;

export type ShowcaseSlice = keyof typeof SHOWCASE_SLICES;

export type CriteriaField = (typeof CRITERIA_FIELDS)[number];

export type Criterion = {
  field: CriteriaField;
  op: "eq" | "ne";
  value: string;
};

export function labelOf(map: Record<string, string>, code: string | null | undefined): string {
  if (!code) return "—";
  return map[code] ?? code;
}

export function ageOn(birthDay: string, on: string): number {
  const [by, bm, bd] = birthDay.split("-").map(Number);
  const [oy, om, od] = on.split("-").map(Number);
  let age = oy - by;
  if (om < bm || (om === bm && od < bd)) age -= 1;
  return age;
}

export function assertSnapshotDate(dt: string): string {
  if (!/^\d{4}-\d{2}-01$/.test(dt)) {
    throw new Error(
      "Дата витрины dt — первое число месяца, например 2026-12-01. Чтобы получить сведения за ноябрь, укажите 1 декабря.",
    );
  }
  return dt;
}

export function snapshotForMonth(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month.trim());
  if (!match) {
    throw new Error(
      "Месяц сведений указывается как 2026-10. Это октябрь: в ФЕРЗЛ уйдёт 2026-11-01, в файле период будет 10.2026.",
    );
  }
  const monthNum = Number(match[2]);
  if (monthNum < 1 || monthNum > 12) {
    throw new Error("Месяц должен быть от 01 до 12.");
  }
  let year = Number(match[1]);
  let next = monthNum + 1;
  if (next === 13) {
    next = 1;
    year += 1;
  }
  return `${year}-${String(next).padStart(2, "0")}-01`;
}

export function periodBefore(dt: string): string {
  const [yearText, monthText] = dt.split("-");
  let year = Number(yearText);
  let month = Number(monthText) - 1;
  if (month === 0) {
    month = 12;
    year -= 1;
  }
  return `${String(month).padStart(2, "0")}.${year}`;
}

export function periodToDate(period: string): string | null {
  const match = /^(\d{2})\.(\d{4})$/.exec(period.trim());
  if (!match) return null;
  return `${match[2]}-${match[1]}-01`;
}

export function parseDateRu(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ru = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(trimmed);
  if (ru) return `${ru[3]}-${ru[2]}-${ru[1]}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  return null;
}

export function formatDateRu(value: string | null | undefined): string {
  if (!value) return "—";
  const iso = value.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return value;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function normalizeCriteria(input: unknown): Criterion[] {
  if (input == null) return [];
  if (!Array.isArray(input)) {
    throw new Error("Критерии витрины передаются списком.");
  }
  return input.map((item, index) => {
    if (!item || typeof item !== "object") {
      throw new Error(`Критерий ${index + 1} задан неверно.`);
    }
    const row = item as Record<string, unknown>;
    const field = String(row.field ?? "");
    if (!CRITERIA_FIELDS.includes(field as CriteriaField)) {
      throw new Error(`Поле критерия «${field}» схема ТФОМС не принимает.`);
    }
    const op = row.op === "ne" || row.op === 1 || row.op === "1" ? "ne" : "eq";
    const value = String(row.value ?? "").trim();
    if (!value) throw new Error(`У критерия «${field}» пустое значение.`);
    return { field: field as CriteriaField, op, value };
  });
}

export function showcaseCriteria(
  slice: ShowcaseSlice,
  territory: string,
  moCode: string,
  smoCode: string,
): Criterion[] {
  const terr = territory.trim();
  const criteria: Criterion[] = [];
  const ownInsured = slice === "own-insured" || slice === "own-both" || slice === "own-away";
  const foreignInsured = slice === "foreign-here";
  const ownMo = slice === "own-mo" || slice === "own-both" || slice === "foreign-here";
  const foreignMo = slice === "own-away";
  if (ownInsured) criteria.push({ field: "smo_okato", op: "eq", value: terr });
  if (foreignInsured) criteria.push({ field: "smo_okato", op: "ne", value: terr });
  if (ownMo) criteria.push({ field: "mo_okato", op: "eq", value: terr });
  if (foreignMo) criteria.push({ field: "mo_okato", op: "ne", value: terr });
  if (moCode.trim()) criteria.push({ field: "mo_code", op: "eq", value: moCode.trim() });
  if (smoCode.trim()) criteria.push({ field: "smo", op: "eq", value: smoCode.trim() });
  return criteria;
}

const CRITERIA_LABELS: Record<string, string> = {
  smo_okato: "ОКАТО страхования",
  mo_okato: "ОКАТО МО",
  mo_code: "код МО",
  smo: "код СМО",
};

export function describeCriteria(criteria: Array<{ field: string; op: string; value: string }>): string {
  if (criteria.length === 0) return "без критериев";
  return criteria
    .map((item) => `${CRITERIA_LABELS[item.field] ?? item.field} ${item.op === "ne" ? "≠" : "="} ${item.value}`)
    .join(", ");
}

export function remoteCriteria(criteria: Criterion[]): Criterion[] {
  return criteria.filter((item) => item.field === "smo_okato" || item.field === "mo_okato");
}

export function keepShowcaseRow(
  row: { moCode: string; smoCode: string },
  criteria: Criterion[],
): boolean {
  const mo = criteria.filter((item) => item.field === "mo_code");
  const smo = criteria.filter((item) => item.field === "smo");
  if (mo.length > 0 && !mo.some((item) => item.value === row.moCode)) return false;
  if (smo.length > 0 && !smo.some((item) => item.value === row.smoCode)) return false;
  return true;
}

export function matchesCriteria(
  row: Record<string, string>,
  criteria: Criterion[],
): boolean {
  const groups = new Map<string, Criterion[]>();
  for (const criterion of criteria) {
    const list = groups.get(criterion.field) ?? [];
    list.push(criterion);
    groups.set(criterion.field, list);
  }
  for (const [field, list] of groups) {
    const actual = row[field] ?? "";
    const ok = list.some((criterion) =>
      criterion.op === "eq" ? actual === criterion.value : actual !== criterion.value,
    );
    if (!ok) return false;
  }
  return true;
}
