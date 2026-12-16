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

function headerEnd(text: string): { at: number; length: number } | null {
  const crlf = text.indexOf("\r\n\r\n");
  const lf = text.indexOf("\n\n");
  if (crlf < 0 && lf < 0) return null;
  if (crlf >= 0 && (lf < 0 || crlf <= lf)) return { at: crlf, length: 4 };
  return { at: lf, length: 2 };
}

function boundaryOf(contentType: string, bytes: Uint8Array): string | null {
  const named = /boundary\s*=\s*"?([^";\s]+)"?/i.exec(contentType);
  if (named) return named[1];
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 800));
  const sniffed = /(?:^|\n)--([A-Za-z0-9'()+_,.:=?-]{8,})/.exec(head);
  return sniffed ? sniffed[1] : null;
}

export function parseMultipart(bytes: Uint8Array, contentType: string): MimePart[] {
  const boundary = boundaryOf(contentType, bytes);
  if (!boundary) return [];
  const text = new TextDecoder("latin1").decode(bytes);
  if (!text.includes(`--${boundary}`)) return [];
  const chunks = text.split(`--${boundary}`).slice(1);
  const parts: MimePart[] = [];
  for (const chunk of chunks) {
    if (chunk.startsWith("--")) continue;
    const trimmed = chunk.replace(/^\r?\n/, "");
    const end = headerEnd(trimmed);
    if (!end || !/content-|mime-version/i.test(trimmed.slice(0, end.at))) continue;
    const headers = trimmed.slice(0, end.at);
    const raw = trimmed.slice(end.at + end.length).replace(/\r?\n$/, "");
    const body = Uint8Array.from(raw, (char) => char.charCodeAt(0));
    parts.push({ headers, body });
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
    if (part) return part.body;
    const zip = parts.find((item) => item.body[0] === 0x50 && item.body[1] === 0x4b);
    if (zip) return zip.body;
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
