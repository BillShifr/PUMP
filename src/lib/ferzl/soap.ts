import { csvTextFromPayload } from "./csv";
import type { Criterion } from "../domain";

export type PersonCard = {
  oip: string;
  surname: string;
  firstName: string;
  patronymic: string;
  birthDay: string | null;
  gender: string;
  deathDate: string | null;
  enp: string;
  policySeries: string;
  policyNumber: string;
  policyType: string;
  policyStatus: string;
  policyBegin: string | null;
  policyEnd: string | null;
  smoCode: string;
  smoName: string;
  smoOgrn: string;
  insuranceOkato: string;
  attachments: Array<{
    areaType: string;
    attachMethod: string;
    dateBegin: string | null;
    dateEnd: string | null;
    moCode: string;
    branchId: string;
    moOkato: string;
    attachStatus: string;
    depId: string;
  }>;
};

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function envelope(namespace: string, method: string, inner: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:tns="${xmlEscape(namespace)}">
  <soapenv:Body>
    <tns:${method}>
      ${inner}
    </tns:${method}>
  </soapenv:Body>
</soapenv:Envelope>`;
}

function tag(name: string, value: string): string {
  return `<tns:${name}>${xmlEscape(value)}</tns:${name}>`;
}

export type ShowcaseShape = "tfoms" | "mo";

function criteriaXml(criteria: Criterion[], shape: ShowcaseShape): string {
  const blocks = criteria
    .map(
      (criterion) => `<tns:criteria>
        <tns:fieldNameAttached>${xmlEscape(criterion.field)}</tns:fieldNameAttached>
        <tns:logicOperation>${criterion.op === "ne" ? "1" : "0"}</tns:logicOperation>
        <tns:value>${xmlEscape(criterion.value)}</tns:value>
      </tns:criteria>`,
    )
    .join("");
  return shape === "mo" ? `<tns:criteries>${blocks}</tns:criteries>` : blocks;
}

function showcaseEnvelope(version: string, body: string): string {
  const schema = `http://ffoms.ru/types/${version}/mpiAsyncOperationsSchema`;
  const common = `http://ffoms.ru/types/${version}/commonTypes`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:tns="${schema}" xmlns:com="${common}">
  <soapenv:Header/>
  <soapenv:Body>
    ${body}
  </soapenv:Body>
</soapenv:Envelope>`;
}

export function buildAttachStart(
  version: string,
  externalRequestId: string,
  dt: string,
  criteria: Criterion[],
  shape: ShowcaseShape = "tfoms",
): string {
  return showcaseEnvelope(
    version,
    `<tns:getViewDataAttachStartRequest>
      <com:externalRequestId>${xmlEscape(externalRequestId)}</com:externalRequestId>
      <tns:dt>${xmlEscape(dt)}</tns:dt>
      ${criteriaXml(criteria, shape)}
    </tns:getViewDataAttachStartRequest>`,
  );
}

export function buildAttachPoll(
  version: string,
  externalRequestId: string,
  opToken: string,
): string {
  return showcaseEnvelope(
    version,
    `<tns:getViewDataAttachPollRequest>
      <com:externalRequestId>${xmlEscape(externalRequestId)}</com:externalRequestId>
      <com:opToken>${xmlEscape(opToken)}</com:opToken>
    </tns:getViewDataAttachPollRequest>`,
  );
}

export function buildTfomsPersonData(
  version: string,
  externalRequestId: string,
  enp: string,
  dt: string,
): string {
  const schema = `http://ffoms.ru/types/${version}/mpiPersonInfoSchema`;
  const common = `http://ffoms.ru/types/${version}/commonTypes`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:mpip="${schema}" xmlns:com="${common}">
  <soapenv:Header/>
  <soapenv:Body>
    <mpip:getPersonDataRequest>
      <com:externalRequestId>${xmlEscape(externalRequestId)}</com:externalRequestId>
      <mpip:personDataSearchParams>
        <mpip:personSearchInfo>
          <mpip:pcy>
            <com:enp>${xmlEscape(enp)}</com:enp>
          </mpip:pcy>
        </mpip:personSearchInfo>
        <mpip:dt>${xmlEscape(dt)}</mpip:dt>
      </mpip:personDataSearchParams>
    </mpip:getPersonDataRequest>
  </soapenv:Body>
</soapenv:Envelope>`;
}

export function buildGetPersonData(
  namespace: string,
  externalRequestId: string,
  enp: string,
): string {
  return envelope(
    namespace,
    "getPersonData",
    `${tag("externalRequestId", externalRequestId)}
    <tns:personDataSearchParams>
      <tns:personSearchInfo>
        <tns:pcy>${tag("enp", enp)}</tns:pcy>
      </tns:personSearchInfo>
      ${tag("show", "PERSON OMS_POLICY ATTACH")}
    </tns:personDataSearchParams>`,
  );
}

export function localText(xml: string, name: string): string {
  const match = new RegExp(
    `<(?:[\\w.-]+:)?${name}\\b[^>]*>([^<]*)</(?:[\\w.-]+:)?${name}>`,
  ).exec(xml);
  return match ? decodeXml(match[1].trim()) : "";
}

export function localBlocks(xml: string, name: string): string[] {
  const re = new RegExp(
    `<(?:[\\w.-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>`,
    "g",
  );
  return [...xml.matchAll(re)].map((match) => match[1]);
}

function attachmentRank(item: { areaType: string; attachStatus: string }): number {
  const therapy = item.areaType === "1";
  const acting = item.attachStatus === "ДПП";
  if (therapy && acting) return 0;
  if (therapy) return 1;
  if (acting) return 2;
  return 3;
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export function soapFault(xml: string): string {
  return (
    localText(xml, "faultstring") ||
    localText(xml, "message") ||
    localText(xml, "Text")
  );
}

export function targetNamespace(wsdl: string): string {
  const match = /targetNamespace="([^"]+)"/.exec(wsdl);
  if (!match) throw new Error("В WSDL нет targetNamespace.");
  return match[1];
}

export type MimePart = { headers: string; body: Uint8Array };

function headerEndOffset(chunk: Uint8Array): { at: number; length: number } | null {
  const limit = Math.min(chunk.length, 8192);
  let lineFeed = -1;
  for (let index = 0; index < limit - 1; index += 1) {
    if (
      chunk[index] === 0x0d &&
      chunk[index + 1] === 0x0a &&
      index + 3 < limit &&
      chunk[index + 2] === 0x0d &&
      chunk[index + 3] === 0x0a
    ) {
      return { at: index, length: 4 };
    }
    if (lineFeed < 0 && chunk[index] === 0x0a && chunk[index + 1] === 0x0a) lineFeed = index;
  }
  if (lineFeed >= 0) return { at: lineFeed, length: 2 };
  return null;
}

function boundaryOf(contentType: string, bytes: Uint8Array): string | null {
  const named = /boundary\s*=\s*"?([^";\s]+)"?/i.exec(contentType);
  if (named) return named[1];
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 800));
  const sniffed = /(?:^|\n)--([A-Za-z0-9'()+_,.:=?-]{8,})/.exec(head);
  return sniffed ? sniffed[1] : null;
}

function latin1(text: string): Uint8Array {
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

function findBytes(haystack: Uint8Array, needle: Uint8Array, from: number): number {
  for (let index = from; index <= haystack.length - needle.length; index += 1) {
    let same = true;
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (haystack[index + offset] !== needle[offset]) {
        same = false;
        break;
      }
    }
    if (same) return index;
  }
  return -1;
}

function findBoundary(bytes: Uint8Array, marker: Uint8Array, from: number): number {
  let cursor = from;
  while (cursor <= bytes.length - marker.length) {
    const found = findBytes(bytes, marker, cursor);
    if (found < 0) return -1;
    if (found === 0 || bytes[found - 1] === 0x0a) return found;
    cursor = found + 1;
  }
  return -1;
}

export function parseMultipart(bytes: Uint8Array, contentType: string): MimePart[] {
  const boundary = boundaryOf(contentType, bytes);
  if (!boundary) return [];
  const marker = latin1(`--${boundary}`);
  const parts: MimePart[] = [];
  let at = findBoundary(bytes, marker, 0);
  while (at >= 0) {
    let start = at + marker.length;
    if (bytes[start] === 0x2d && bytes[start + 1] === 0x2d) break;
    if (bytes[start] === 0x0d) start += 1;
    if (bytes[start] === 0x0a) start += 1;
    const next = findBoundary(bytes, marker, start);
    if (next < 0) break;
    let end = next;
    if (end >= 2 && bytes[end - 2] === 0x0d && bytes[end - 1] === 0x0a) end -= 2;
    else if (end >= 1 && bytes[end - 1] === 0x0a) end -= 1;
    const chunk = bytes.slice(start, end);
    const split = headerEndOffset(chunk);
    if (split) {
      const headers = new TextDecoder("latin1").decode(chunk.slice(0, split.at));
      if (/content-|mime-version/i.test(headers)) {
        parts.push({ headers, body: chunk.slice(split.at + split.length) });
      }
    }
    at = next;
  }
  return parts;
}

export function soapPart(parts: MimePart[]): MimePart | null {
  return (
    parts.find((part) => /xml|xop\+xml/i.test(part.headers)) ??
    parts.find((part) => part.body[0] === 0x3c) ??
    null
  );
}

function decodePart(part: MimePart): Uint8Array {
  if (!/content-transfer-encoding:\s*base64/i.test(part.headers)) return part.body;
  if (part.body.length > 32_000_000) {
    throw new Error("Вложение в base64 больше 32 МБ. Такой ответ нельзя собрать одной строкой.");
  }
  const text = new TextDecoder("latin1").decode(part.body).replace(/\s/g, "");
  return Uint8Array.from(Buffer.from(text, "base64"));
}

function cidToken(value: string): string {
  let text = value.trim().replace(/^cid:/i, "").replace(/^<|>$/g, "");
  try {
    text = decodeURIComponent(text);
  } catch {
    text = value;
  }
  return text.split("@")[0].toLowerCase();
}

export function contentBytes(xml: string, parts: MimePart[]): Uint8Array | null {
  const include = /href="cid:([^"]+)"/i.exec(xml);
  if (include) {
    const wanted = cidToken(include[1]);
    const part = parts.find((item) => {
      const header = /content-id:\s*<?([^>\r\n]+)>?/i.exec(item.headers);
      return header ? cidToken(header[1]) === wanted : item.headers.toLowerCase().includes(wanted);
    });
    if (part) return decodePart(part);
    const zip = parts.find((item) => {
      const body = decodePart(item);
      return body[0] === 0x50 && body[1] === 0x4b;
    });
    if (zip) return decodePart(zip);
    throw new Error(`В ответе MTOM нет части ${include[1]}. Частей в ответе: ${parts.length}.`);
  }
  const content = localText(xml, "content");
  if (!content) return null;
  const cleaned = content.replace(/\s/g, "");
  return Uint8Array.from(Buffer.from(cleaned, "base64"));
}

export function showcaseFromSoap(xml: string, parts: MimePart[]) {
  const bytes = contentBytes(xml, parts);
  if (!bytes) return null;
  return csvTextFromPayload(bytes);
}

export function parsePersonCard(xml: string, fallbackEnp: string): PersonCard {
  const person = localBlocks(xml, "personItems")[0] ?? xml;
  const policy = localBlocks(xml, "policyItems")[0] ?? "";
  const attachments = localBlocks(xml, "attachItems").map((block) => ({
    areaType: localText(block, "areaType"),
    attachMethod: localText(block, "attachMethod"),
    dateBegin: localText(block, "dateAttachB") || null,
    dateEnd: localText(block, "dateAttachE") || null,
    moCode: localText(block, "moCode") || localText(block, "moСode"),
    branchId: localText(block, "moFId"),
    moOkato: localText(block, "moOkato"),
    attachStatus: localText(block, "attachStatus"),
    depId: localText(block, "depId"),
  }));
  attachments.sort((left, right) => attachmentRank(left) - attachmentRank(right));
  return {
    oip: localText(xml, "oip"),
    surname: localText(person, "surname"),
    firstName: localText(person, "firstName"),
    patronymic: localText(person, "patronymic"),
    birthDay: localText(person, "birthDay") || null,
    gender: localText(person, "gender") || localText(policy, "gender"),
    deathDate: localText(person, "deathDate") || null,
    enp: localText(policy, "enp") || fallbackEnp,
    policySeries: localText(policy, "pcySer"),
    policyNumber: localText(policy, "pcyNum"),
    policyType: localText(policy, "pcyType"),
    policyStatus: localText(policy, "pcyStatus"),
    policyBegin: localText(policy, "pcyDateB") || null,
    policyEnd: localText(policy, "pcyDateE") || null,
    smoCode: localText(policy, "insurfCode") || localText(policy, "insurCode"),
    smoName: localText(policy, "insurfName") || localText(policy, "insurName"),
    smoOgrn: localText(policy, "insurfOgrn"),
    insuranceOkato: localText(policy, "okato"),
    attachments,
  };
}
