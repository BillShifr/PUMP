import { unzipSync } from "fflate";
import { parseDateRu, periodToDate } from "../domain";

export type ShowcaseRow = {
  period: string;
  periodDate: string;
  enp: string;
  smoCode: string;
  smoName: string;
  smoOkato: string;
  gender: string;
  age: string;
  moCode: string;
  moId: string;
  moName: string;
  moTerritory: string;
  branchId: string;
  depCode: string;
  depKind: string;
  areaId: string;
  fundingType: string;
  areaType: string;
  attachMethod: string;
  dateBegin: string | null;
  dateEnd: string | null;
  doctorId: string;
  doctorBegin: string | null;
  attachStatus: string;
};

const COLUMNS = 23;

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (char === delimiter && !quoted) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function delimiterOf(sample: string): string {
  const semis = (sample.match(/;/g) ?? []).length;
  const commas = (sample.match(/,/g) ?? []).length;
  return semis >= commas ? ";" : ",";
}

export function parseShowcaseCsv(text: string): ShowcaseRow[] {
  const body = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = body.split("\n").filter((line) => line.trim().length > 0);
  if (lines.length === 0) return [];
  const delimiter = delimiterOf(lines[0]);
  const rows: ShowcaseRow[] = [];
  for (const line of lines) {
    const cells = splitCsvLine(line, delimiter);
    if (cells.length < COLUMNS) {
      throw new Error(
        `В строке витрины ${cells.length} колонок, в описании ФЕРЗЛ их ${COLUMNS}.`,
      );
    }
    if (/период/i.test(cells[0]) && !/^\d{2}\.\d{4}$/.test(cells[0])) continue;
    const periodDate = periodToDate(cells[0]);
    if (!periodDate) {
      throw new Error(`Период «${cells[0]}» не в формате ММ.ГГГГ.`);
    }
    if (!/^\d{16}$/.test(cells[1])) {
      throw new Error(`ЕНП «${cells[1]}» должен состоять из 16 цифр.`);
    }
    rows.push({
      period: cells[0],
      periodDate,
      enp: cells[1],
      smoCode: cells[2],
      smoName: cells[3],
      smoOkato: cells[4],
      gender: cells[5],
      age: cells[6],
      moCode: cells[7],
      moId: cells[8],
      moName: cells[9],
      moTerritory: cells[10],
      branchId: cells[11],
      depCode: cells[12],
      depKind: cells[13],
      areaId: cells[14],
      fundingType: cells[15],
      areaType: cells[16],
      attachMethod: cells[17],
      dateBegin: parseDateRu(cells[18]),
      dateEnd: parseDateRu(cells[19]),
      doctorId: cells[20],
      doctorBegin: parseDateRu(cells[21]),
      attachStatus: cells[22],
    });
  }
  return rows;
}

function csvCell(value: string): string {
  if (/[;"\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function showcaseToCsv(rows: ShowcaseRow[]): string {
  return rows
    .map((row) =>
      [
        row.period,
        row.enp,
        row.smoCode,
        row.smoName,
        row.smoOkato,
        row.gender,
        row.age,
        row.moCode,
        row.moId,
        row.moName,
        row.moTerritory,
        row.branchId,
        row.depCode,
        row.depKind,
        row.areaId,
        row.fundingType,
        row.areaType,
        row.attachMethod,
        row.dateBegin ? formatRu(row.dateBegin) : "",
        row.dateEnd ? formatRu(row.dateEnd) : "",
        row.doctorId,
        row.doctorBegin ? formatRu(row.doctorBegin) : "",
        row.attachStatus,
      ]
        .map(csvCell)
        .join(";"),
    )
    .join("\n");
}

function formatRu(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-");
  return `${day}.${month}.${year}`;
}

export function integerOrNull(value: string): number | null {
  if (!/^\d{1,3}$/.test(value.trim())) return null;
  return Number(value.trim());
}

export function decodeCsvBytes(bytes: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (!utf8.includes("\uFFFD")) return utf8.replace(/^\uFEFF/, "");
  return new TextDecoder("windows-1251").decode(bytes);
}

export function csvTextFromPayload(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const files = unzipSync(bytes);
    const name =
      Object.keys(files).find((item) => item.toLowerCase().endsWith(".csv")) ??
      Object.keys(files)[0];
    if (!name) throw new Error("Архив витрины пуст.");
    return decodeCsvBytes(files[name]);
  }
  return decodeCsvBytes(bytes);
}
