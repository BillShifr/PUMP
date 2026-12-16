import assert from "node:assert/strict";
import test from "node:test";
import { unzipSync, zipSync } from "fflate";
import { iamTokenUrl, moServiceUrl, personServiceUrl } from "../src/lib/config";
import { errorChain, explainNetwork, showcaseCalls } from "../src/lib/ferzl/client";
import { describeCriteria, keepShowcaseRow, matchesCriteria, periodBefore, remoteCriteria, showcaseCriteria, snapshotForMonth } from "../src/lib/domain";
import { csvTextFromPayload, integerOrNull, parseShowcaseCsv, showcaseToCsv } from "../src/lib/ferzl/csv";
import { mockShowcase } from "../src/lib/ferzl/fixture";
import { hashPassword, verifyPassword } from "../src/lib/passwords";
import { rejectCrossSite } from "../src/lib/guard";
import {
  buildAttachStart,
  contentBytes,
  parseMultipart,
  buildTfomsPersonData,
  localText,
  parsePersonCard,
  targetNamespace,
} from "../src/lib/ferzl/soap";

test("промышленный токен идёт на PD20, а не на PD15", () => {
  assert.match(iamTokenUrl("prod"), /^https:\/\/auth\.ffoms\.gov\.ru\//);
  assert.doesNotMatch(iamTokenUrl("prod"), /pd15/);
  assert.match(personServiceUrl("prod", "24.1.2"), /client-iam\.prod\.pd20\.foms\.gtp/);
  assert.match(iamTokenUrl("int"), /pd15/);
});

test("адрес витрины остаётся ferzl.ffoms.gov.ru, карточка может идти на client-iam", () => {
  process.env.FERZL_SOAP_HOST = "https://client-iam.prod.pd20.foms.gtp";
  try {
    assert.match(
      personServiceUrl("prod", "24.1.2"),
      /^https:\/\/client-iam\.prod\.pd20\.foms\.gtp\/erzl\/api\/t-foms\//,
    );
    assert.match(
      moServiceUrl("prod", "24.1.2", "mpiAsyncOperationsServiceWs"),
      /^https:\/\/ferzl\.ffoms\.gov\.ru\/erzl\/api\/mo\//,
    );
  } finally {
    delete process.env.FERZL_SOAP_HOST;
  }
});

test("таймаут витрины не выдаётся за обрыв auth.ffoms.gov.ru", async () => {
  const text = await explainNetwork(new Error("The operation was aborted due to timeout"));
  assert.equal(text.includes("auth.ffoms.gov.ru"), false);
});

test("сетевая ошибка показывает таймаут порта 443, а не голое fetch failed", () => {
  const error = new Error("fetch failed");
  error.cause = new Error("Connect Timeout Error (attempted address: auth.ffoms.gov.ru:443, timeout: 10000ms)");
  assert.match(errorChain(error), /auth\.ffoms\.gov\.ru:443/);
  assert.equal(errorChain(error).includes("fetch failed"), false);
});

test("витрина ТФОМС идёт туда же, куда карточка 24.1.2", () => {
  const calls = showcaseCalls(
    "https://client-iam.prod.pd20.foms.gtp",
    "https://ferzl.ffoms.gov.ru",
  );
  assert.equal(
    calls[0].endpoint,
    "https://client-iam.prod.pd20.foms.gtp/erzl/api/t-foms/integration/ws/24.1.2/wsdl/mpiAsyncOperationsServiceWs",
  );
  assert.equal(calls[0].version, "24.1.2");
  assert.equal(calls[0].shape, "tfoms");
  assert.equal(
    calls.at(-1)?.endpoint,
    "https://ferzl.ffoms.gov.ru/erzl/api/mo/ws/26.2.2/mpiAsyncOperationsServiceWs",
  );
});

test("zip из MIME-части распаковывается теми же байтами", () => {
  const csv = new TextEncoder().encode("10.2026;1234567890123456\n");
  const zipped = zipSync({ "attach.csv": csv });
  const boundary = "99307e29-19a8-4d7d-9635-94441769171f";
  const preamble = `--${boundary}\r\nContent-Type: application/xop+xml\r\nContent-ID: <root>\r\n\r\n<xop:Include href="cid:${boundary}%40ffoms.ru"/>\r\n`;
  const attachment = `--${boundary}\r\nContent-ID: <${boundary}@ffoms.ru>\r\nContent-Type: application/zip\r\n\r\n`;
  const closing = `\r\n--${boundary}--\r\n`;
  const bytes = new Uint8Array(preamble.length + attachment.length + zipped.length + closing.length);
  let offset = 0;
  for (const piece of [preamble, attachment]) {
    for (let index = 0; index < piece.length; index += 1) bytes[offset++] = piece.charCodeAt(index);
  }
  bytes.set(zipped, offset);
  offset += zipped.length;
  for (let index = 0; index < closing.length; index += 1) bytes[offset++] = closing.charCodeAt(index);
  const parts = parseMultipart(bytes, `multipart/related; boundary="${boundary}"`);
  const xml = new TextDecoder().decode(parts[0].body);
  const unpacked = unzipSync(contentBytes(xml, parts) ?? new Uint8Array());
  assert.equal(new TextDecoder().decode(unpacked["attach.csv"]), "10.2026;1234567890123456\n");
});

test("MTOM с переносами LF и type перед boundary разбирается на две части", () => {
  const boundary = "99307e29-19a8-4d7d-9635-94441769171f";
  const body = [
    `--${boundary}`,
    "Content-Type: application/xop+xml",
    "Content-ID: <root>",
    "",
    `<xop:Include href="cid:${boundary}%40ffoms.ru"/>`,
    `--${boundary}`,
    `Content-ID: <${boundary}@ffoms.ru>`,
    "Content-Type: application/zip",
    "",
    "PK\u0003\u0004",
    `--${boundary}--`,
    "",
  ].join("\n");
  const type = `Multipart/Related; type="application/xop+xml"; boundary="${boundary}"; start="<root>"`;
  const parts = parseMultipart(Uint8Array.from(body, (char) => char.charCodeAt(0)), type);
  assert.equal(parts.length, 2);
  const xml = new TextDecoder().decode(parts[0].body);
  const bytes = contentBytes(xml, parts);
  assert.equal(bytes?.[0], 0x50);
});

test("MTOM находит архив, когда @ в ссылке записан как %40", () => {
  const xml = `<xop:Include href="cid:87a15fd2-88dd-4d3d-a5c2-2627d3cd32fe%40ffoms.ru"/>`;
  const bytes = contentBytes(xml, [
    {
      headers: "Content-ID: <87a15fd2-88dd-4d3d-a5c2-2627d3cd32fe@ffoms.ru>\r\nContent-Type: application/zip",
      body: Uint8Array.from([0x50, 0x4b, 3, 4]),
    },
  ]);
  assert.equal(bytes?.[0], 0x50);
  assert.equal(bytes?.[1], 0x4b);
});

test("пустой возраст не становится NaN", () => {
  assert.equal(integerOrNull(""), null);
  assert.equal(integerOrNull("—"), null);
  assert.equal(integerOrNull("65"), 65);
});

test("витрина за март запрашивается первым апреля", () => {
  assert.equal(periodBefore("2023-04-01"), "03.2023");
  assert.equal(snapshotForMonth("2026-10"), "2026-11-01");
  assert.equal(periodBefore(snapshotForMonth("2026-10")), "10.2026");
  assert.equal(snapshotForMonth("2026-12"), "2027-01-01");
});

test("карточка задания называет ОКАТО и код МО отдельно", () => {
  assert.equal(
    describeCriteria(showcaseCriteria("own-mo", "71100", "810126", "")),
    "ОКАТО МО = 71100, код МО = 810126",
  );
});

test("код МО не уходит в ФЕРЗЛ как ОКАТО", () => {
  const criteria = showcaseCriteria("own-mo", "71100", "810126", "81008");
  assert.deepEqual(remoteCriteria(criteria), [{ field: "mo_okato", op: "eq", value: "71100" }]);
  assert.equal(keepShowcaseRow({ moCode: "810126", smoCode: "81008" }, criteria), true);
  assert.equal(keepShowcaseRow({ moCode: "860001", smoCode: "81008" }, criteria), false);
});

test("критерии одного поля складываются через или, разные поля через и", () => {
  const row = { area_type: "1", smo_okato: "65000" };
  assert.equal(
    matchesCriteria(row, [
      { field: "area_type", op: "eq", value: "1" },
      { field: "area_type", op: "eq", value: "2" },
    ]),
    true,
  );
  assert.equal(
    matchesCriteria(row, [
      { field: "area_type", op: "eq", value: "3" },
      { field: "smo_okato", op: "eq", value: "65000" },
    ]),
    false,
  );
  assert.equal(
    matchesCriteria(row, [{ field: "smo_okato", op: "ne", value: "45000" }]),
    true,
  );
});

test("учебная витрина разбирается как CSV ФЕРЗЛ и фильтрует чужую территорию", () => {
  const rows = mockShowcase("2026-12-01", [
    { field: "smo_okato", op: "ne", value: "65000" },
  ]);
  assert.ok(rows.every((row) => row.smoOkato === "45000"));
  assert.equal(rows[0].period, "11.2026");
  const parsed = parseShowcaseCsv(showcaseToCsv(rows));
  assert.equal(parsed.length, rows.length);
  assert.equal(parsed[0].enp, rows[0].enp);
});

test("csv из zip в windows-1251", () => {
  const text = showcaseToCsv(mockShowcase("2026-12-01", []).slice(0, 1));
  const bytes = new TextEncoder().encode(text);
  const zipped = zipSync({ "attach.csv": bytes });
  const decoded = csvTextFromPayload(zipped);
  assert.match(decoded, /9999000000000001/);
});

test("пароль сотрудника не хранится открытым текстом", () => {
  const stored = hashPassword("phrase-for-hash");
  assert.equal(stored.includes("phrase-for-hash"), false);
  assert.equal(verifyPassword("phrase-for-hash", stored), true);
  assert.equal(verifyPassword("wrong-pass", stored), false);
});

test("чужой сайт не меняет состояние", () => {
  const blocked = rejectCrossSite(new Request("http://app/api/pulls", { method: "POST", headers: { "sec-fetch-site": "cross-site" } }));
  assert.equal(blocked?.status, 403);
  const browser = rejectCrossSite(new Request("http://app/api/pulls", { method: "POST", headers: { "sec-fetch-site": "same-origin" } }));
  assert.equal(browser, null);
  const curl = rejectCrossSite(
    new Request("http://app/api/pulls", { method: "POST", headers: { origin: "http://app" } }),
  );
  assert.equal(curl, null);
  const bare = rejectCrossSite(new Request("http://app/api/pulls", { method: "POST" }));
  assert.equal(bare?.status, 403);
});

test("конверт витрины повторяет элемент getViewDataAttachStartRequest из WSDL ТФОМС", () => {
  const xml = buildAttachStart("24.1.2", "11111111-1111-1111-1111-111111111111", "2026-12-01", [
    { field: "smo_okato", op: "eq", value: "71100" },
  ]);
  assert.match(xml, /<tns:getViewDataAttachStartRequest>/);
  assert.match(xml, /xmlns:tns="http:\/\/ffoms.ru\/types\/24.1.2\/mpiAsyncOperationsSchema"/);
  assert.match(xml, /xmlns:com="http:\/\/ffoms.ru\/types\/24.1.2\/commonTypes"/);
  assert.match(xml, /<com:externalRequestId>11111111-1111-1111-1111-111111111111<\/com:externalRequestId>/);
  assert.match(xml, /<tns:dt>2026-12-01<\/tns:dt>/);
  assert.match(xml, /<tns:fieldNameAttached>smo_okato<\/tns:fieldNameAttached>/);
  assert.match(xml, /<tns:logicOperation>0<\/tns:logicOperation>/);
  assert.doesNotMatch(xml, /<tns:criteries>/);
  const mo = buildAttachStart("26.2.2", "11111111-1111-1111-1111-111111111111", "2026-12-01", [
    { field: "smo_okato", op: "eq", value: "71100" },
  ], "mo");
  assert.match(mo, /<tns:criteries>/);
  assert.match(mo, /xmlns:tns="http:\/\/ffoms.ru\/types\/26.2.2\/mpiAsyncOperationsSchema"/);
});

test("ответ getPersonData читается по локальным именам", () => {
  const xml = `<pd><oip>enc:1</oip><personItems><surname>Соколова</surname><firstName>Мария</firstName><patronymic>Игоревна</patronymic><birthDay>1986-03-12</birthDay><gender>2</gender></personItems><policyItems><enp>9999000000000001</enp><pcyStatus>действует</pcyStatus><insurfCode>66001</insurfCode></policyItems><attachItems><areaType>1</areaType><attachMethod>2</attachMethod><dateAttachB>2022-04-04</dateAttachB><moCode>650007</moCode><attachStatus>действует</attachStatus></attachItems></pd>`;
  const card = parsePersonCard(xml, "9999000000000001");
  assert.equal(card.surname, "Соколова");
  assert.equal(card.attachments[0].moCode, "650007");
  assert.equal(localText(xml, "oip"), "enc:1");
});

test("карточка ТФОМС повторяет рабочий конверт 24.1.2", () => {
  const xml = buildTfomsPersonData("24.1.2", "11111111-1111-1111-1111-111111111111", "9999000000000001", "2024-03-15");
  assert.match(xml, /xmlns:mpip="http:\/\/ffoms.ru\/types\/24.1.2\/mpiPersonInfoSchema"/);
  assert.match(xml, /<com:enp>9999000000000001<\/com:enp>/);
  assert.match(xml, /<mpip:dt>2024-03-15<\/mpip:dt>/);
  assert.match(xml, /getPersonDataRequest/);
});

test("из нескольких прикреплений первым берётся терапевтическое ДПП", () => {
  const xml = `<pd>
    <attachItems><areaType>3</areaType><attachStatus>ДПП</attachStatus><moCode>1</moCode></attachItems>
    <attachItems><areaType>1</areaType><attachStatus>ДПП</attachStatus><moCode>2</moCode></attachItems>
  </pd>`;
  const card = parsePersonCard(xml, "9999000000000001");
  assert.equal(card.attachments[0].moCode, "2");
});

test("из WSDL берётся targetNamespace, а не выдуманный", () => {
  assert.equal(
    targetNamespace('<definitions targetNamespace="http://erzl.ffoms.ru/mo/v26"/>'),
    "http://erzl.ffoms.ru/mo/v26",
  );
});
