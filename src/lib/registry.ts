import { appConfig } from "./config";
import { ensureDb, one, query } from "./db";
import {
  assertSnapshotDate,
  keepShowcaseRow,
  normalizeCriteria,
  periodBefore,
  periodToDate,
  remoteCriteria,
  type Criterion,
} from "./domain";
import { HttpError } from "./guard";
import { hashPassword, hashToken, newSessionToken, verifyPassword } from "./passwords";
import { fetchPerson, pd20Status, pollAttachView, runtimeConfig, startAttachView, warmToken } from "./ferzl/client";
import { decodeCsvBytes, integerOrNull, parseShowcaseCsv, type ShowcaseRow } from "./ferzl/csv";
import { fileFlags, showcaseCsvPath, storeShowcasePayload } from "./ferzl/files";
import { findFixture, mockShowcase } from "./ferzl/fixture";
import type { PersonCard } from "./ferzl/soap";

export type SessionUser = {
  id: string;
  login: string;
  fullName: string;
  role: "admin" | "operator" | "viewer";
  organizationId: string;
};

type OrgRow = {
  id: string;
  name: string;
  mo_code: string;
  mo_oid: string;
  ogrn: string;
  okato: string;
  branch_id: string;
};

const SESSION_HOURS = 12;

export async function login(loginName: string, password: string): Promise<{
  token: string;
  user: SessionUser;
}> {
  await ensureDb();
  const row = await one<{
    id: string;
    organization_id: string;
    login: string;
    password_hash: string;
    full_name: string;
    role: SessionUser["role"];
    active: boolean;
  }>("SELECT * FROM users WHERE login = $1", [loginName.trim()]);
  if (!row || !row.active || !verifyPassword(password, row.password_hash)) {
    throw new HttpError(401, "Неверный логин или пароль.");
  }
  const token = newSessionToken();
  await query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + interval '${SESSION_HOURS} hours')`,
    [hashToken(token), row.id],
  );
  return {
    token,
    user: {
      id: row.id,
      login: row.login,
      fullName: row.full_name,
      role: row.role,
      organizationId: row.organization_id,
    },
  };
}

export async function needsSetup(): Promise<boolean> {
  await ensureDb();
  const row = await one<{ n: string }>("SELECT count(*)::text AS n FROM users");
  return Number(row?.n ?? 0) === 0;
}

export async function createFirstAdmin(input: {
  login: string;
  password: string;
  fullName: string;
}): Promise<{ token: string; user: SessionUser }> {
  await ensureDb();
  const loginName = input.login.trim();
  const fullName = input.fullName.trim();
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(loginName)) {
    throw new HttpError(400, "Логин: 3–40 символов, латиница, цифры, точка, дефис.");
  }
  if (input.password.length < 8) throw new HttpError(400, "Пароль не короче 8 символов.");
  if (fullName.length < 3) throw new HttpError(400, "Укажите ФИО.");
  const org = await one<{ id: string }>("SELECT id FROM organizations LIMIT 1");
  if (!org) throw new HttpError(500, "Организация не найдена.");
  const inserted = await one<{ id: string }>(
    `INSERT INTO users (id, organization_id, login, password_hash, full_name, role)
     SELECT $1, $2, $3, $4, $5, 'admin'
     WHERE NOT EXISTS (SELECT 1 FROM users)
     RETURNING id`,
    [crypto.randomUUID(), org.id, loginName, hashPassword(input.password), fullName],
  );
  if (!inserted) throw new HttpError(409, "Администратор уже создан. Войдите своим логином.");
  await seedDemoIfEmpty();
  return login(loginName, input.password);
}

export async function logout(token: string | undefined): Promise<void> {
  await ensureDb();
  if (!token) return;
  await query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
}

export async function userFromToken(token: string | undefined): Promise<SessionUser | null> {
  await ensureDb();
  if (!token) return null;
  const row = await one<{
    id: string;
    organization_id: string;
    login: string;
    full_name: string;
    role: SessionUser["role"];
    active: boolean;
  }>(
    `SELECT u.id, u.organization_id, u.login, u.full_name, u.role, u.active
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  if (!row || !row.active) return null;
  return {
    id: row.id,
    login: row.login,
    fullName: row.full_name,
    role: row.role,
    organizationId: row.organization_id,
  };
}

export function assertRole(user: SessionUser, roles: SessionUser["role"][]): void {
  if (!roles.includes(user.role)) {
    throw new HttpError(403, "Этой роли действие недоступно.");
  }
}

async function organization(id: string): Promise<OrgRow> {
  const org = await one<OrgRow>("SELECT * FROM organizations WHERE id = $1", [id]);
  if (!org) throw new HttpError(500, "Организация не найдена.");
  return org;
}

export async function seedDemoIfEmpty(): Promise<void> {
  const count = await one<{ n: string }>("SELECT count(*)::text AS n FROM pulls");
  if (count && count.n !== "0") return;
  const admin = await one<{ id: string; organization_id: string; login: string; full_name: string }>(
    `SELECT id, organization_id, login, full_name FROM users
     WHERE role = 'admin' ORDER BY created_at LIMIT 1`,
  );
  if (!admin) return;
  await runPull(
    {
      id: admin.id,
      login: admin.login,
      fullName: admin.full_name,
      role: "admin",
      organizationId: admin.organization_id,
    },
    "2026-12-01",
    [],
    true,
  );
}

async function saveShowcase(orgId: string, pullId: string, rows: ShowcaseRow[]): Promise<void> {
  for (const row of rows) {
    await query(
      `INSERT INTO attachments (
         id, organization_id, pull_id, enp, source, period_date, smo_code, smo_name, smo_okato,
         gender, age, mo_code, mo_id, mo_name, mo_territory, branch_id, dep_code, dep_kind,
         area_id, funding_type, area_type, attach_method, date_begin, date_end, doctor_id,
         doctor_begin, attach_status
       ) VALUES (
         $1,$2,$3,$4,'showcase',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26
       )
       ON CONFLICT (organization_id, enp, period_date, area_type, attach_method)
       WHERE source = 'showcase'
       DO UPDATE SET
         pull_id = EXCLUDED.pull_id,
         smo_code = EXCLUDED.smo_code,
         smo_name = EXCLUDED.smo_name,
         smo_okato = EXCLUDED.smo_okato,
         gender = EXCLUDED.gender,
         age = EXCLUDED.age,
         mo_code = EXCLUDED.mo_code,
         mo_id = EXCLUDED.mo_id,
         mo_name = EXCLUDED.mo_name,
         mo_territory = EXCLUDED.mo_territory,
         branch_id = EXCLUDED.branch_id,
         dep_code = EXCLUDED.dep_code,
         dep_kind = EXCLUDED.dep_kind,
         area_id = EXCLUDED.area_id,
         funding_type = EXCLUDED.funding_type,
         date_begin = EXCLUDED.date_begin,
         date_end = EXCLUDED.date_end,
         doctor_id = EXCLUDED.doctor_id,
         doctor_begin = EXCLUDED.doctor_begin,
         attach_status = EXCLUDED.attach_status`,
      [
        crypto.randomUUID(),
        orgId,
        pullId,
        row.enp,
        row.periodDate,
        row.smoCode,
        row.smoName,
        row.smoOkato,
        row.gender,
        integerOrNull(row.age),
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
        row.dateBegin,
        row.dateEnd,
        row.doctorId,
        row.doctorBegin,
        row.attachStatus,
      ],
    );
  }
}

async function upsertPerson(
  orgId: string,
  card: {
    enp: string;
    oip?: string;
    surname?: string;
    firstName?: string;
    patronymic?: string;
    birthDay?: string | null;
    gender?: string;
    deathDate?: string | null;
    policySeries?: string;
    policyNumber?: string;
    policyType?: string;
    policyStatus?: string;
    policyBegin?: string | null;
    policyEnd?: string | null;
    smoCode?: string;
    smoName?: string;
    smoOgrn?: string;
    insuranceOkato?: string;
    source: string;
    cardStatus: string;
  },
): Promise<string> {
  const row = await one<{ id: string }>(
    `INSERT INTO insured_persons (
       id, organization_id, enp, oip, surname, first_name, patronymic, birth_day, gender,
       death_date, policy_series, policy_number, policy_type, policy_status, policy_begin,
       policy_end, smo_code, smo_name, smo_ogrn, insurance_okato, source, card_status
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22
     )
     ON CONFLICT (organization_id, enp) DO UPDATE SET
       oip = COALESCE(EXCLUDED.oip, insured_persons.oip),
       surname = COALESCE(EXCLUDED.surname, insured_persons.surname),
       first_name = COALESCE(EXCLUDED.first_name, insured_persons.first_name),
       patronymic = COALESCE(EXCLUDED.patronymic, insured_persons.patronymic),
       birth_day = COALESCE(EXCLUDED.birth_day, insured_persons.birth_day),
       gender = COALESCE(EXCLUDED.gender, insured_persons.gender),
       death_date = COALESCE(EXCLUDED.death_date, insured_persons.death_date),
       policy_series = COALESCE(EXCLUDED.policy_series, insured_persons.policy_series),
       policy_number = COALESCE(EXCLUDED.policy_number, insured_persons.policy_number),
       policy_type = COALESCE(EXCLUDED.policy_type, insured_persons.policy_type),
       policy_status = COALESCE(EXCLUDED.policy_status, insured_persons.policy_status),
       policy_begin = COALESCE(EXCLUDED.policy_begin, insured_persons.policy_begin),
       policy_end = COALESCE(EXCLUDED.policy_end, insured_persons.policy_end),
       smo_code = COALESCE(EXCLUDED.smo_code, insured_persons.smo_code),
       smo_name = COALESCE(EXCLUDED.smo_name, insured_persons.smo_name),
       smo_ogrn = COALESCE(EXCLUDED.smo_ogrn, insured_persons.smo_ogrn),
       insurance_okato = COALESCE(EXCLUDED.insurance_okato, insured_persons.insurance_okato),
       source = EXCLUDED.source,
       card_status = EXCLUDED.card_status,
       fetched_at = now()
     RETURNING id`,
    [
      crypto.randomUUID(),
      orgId,
      card.enp,
      card.oip || null,
      card.surname || null,
      card.firstName || null,
      card.patronymic || null,
      card.birthDay || null,
      card.gender || null,
      card.deathDate || null,
      card.policySeries || null,
      card.policyNumber || null,
      card.policyType || null,
      card.policyStatus || null,
      card.policyBegin || null,
      card.policyEnd || null,
      card.smoCode || null,
      card.smoName || null,
      card.smoOgrn || null,
      card.insuranceOkato || null,
      card.source,
      card.cardStatus,
    ],
  );
  return row!.id;
}

async function savePersonAttachments(orgId: string, card: PersonCard): Promise<void> {
  for (const attachment of card.attachments) {
    if (!attachment.areaType) continue;
    await query(
      `INSERT INTO attachments (
         id, organization_id, enp, source, mo_code, branch_id, mo_territory, dep_code,
         area_type, attach_method, date_begin, date_end, attach_status
       ) VALUES ($1,$2,$3,'person',$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (organization_id, enp, area_type) WHERE source = 'person'
       DO UPDATE SET
         mo_code = EXCLUDED.mo_code,
         branch_id = EXCLUDED.branch_id,
         mo_territory = EXCLUDED.mo_territory,
         dep_code = EXCLUDED.dep_code,
         attach_method = EXCLUDED.attach_method,
         date_begin = EXCLUDED.date_begin,
         date_end = EXCLUDED.date_end,
         attach_status = EXCLUDED.attach_status`,
      [
        crypto.randomUUID(),
        orgId,
        card.enp,
        attachment.moCode,
        attachment.branchId,
        attachment.moOkato,
        attachment.depId,
        attachment.areaType,
        attachment.attachMethod,
        attachment.dateBegin,
        attachment.dateEnd,
        attachment.attachStatus,
      ],
    );
  }
}

async function fillPersons(orgId: string, enps: string[], mode: "mock" | "live", dt: string): Promise<number> {
  const config = appConfig();
  const unique = [...new Set(enps)].slice(0, config.identifyLimit);
  let filled = 0;
  for (const enp of unique) {
    if (mode === "mock") {
      const person = findFixture(enp);
      if (!person) {
        await upsertPerson(orgId, { enp, source: "showcase", cardStatus: "только ЕНП" });
        continue;
      }
      await upsertPerson(orgId, {
        enp: person.enp,
        oip: person.oip,
        surname: person.surname,
        firstName: person.firstName,
        patronymic: person.patronymic,
        birthDay: person.birthDay,
        gender: person.gender,
        policyType: person.policyType,
        policyStatus: person.policyStatus,
        smoCode: person.smoCode,
        smoName: person.smoName,
        smoOgrn: person.smoOgrn,
        insuranceOkato: person.smoOkato,
        source: "getPersonData",
        cardStatus: "учебная карточка",
      });
      filled += 1;
      continue;
    }
    try {
      const card = await fetchPerson(enp, periodToDate(periodBefore(dt)) ?? dt);
      await upsertPerson(orgId, {
        ...card,
        source: "getPersonData",
        cardStatus: "получена",
      });
      await savePersonAttachments(orgId, card);
      filled += 1;
    } catch (error) {
      await upsertPerson(orgId, {
        enp,
        source: "showcase",
        cardStatus: error instanceof Error ? error.message : "ошибка getPersonData",
      });
    }
  }
  return filled;
}

function readableFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : "Ошибка опроса витрины";
  if (/0x1fffffe8|longer than/i.test(message)) {
    return "Ответ ФЕРЗЛ слишком большой, чтобы собрать его одной строкой. Если архив уже сохранён, скачайте его кнопкой на карточке.";
  }
  return message;
}

async function publishShowcase(orgId: string, id: string, payload: Uint8Array, criteria: Criterion[]) {
  await storeShowcasePayload(id, payload);
  await query(
    `UPDATE pulls
     SET status = 'completed', ferzl_status = 'COMPLETED', row_count = 0, person_count = 0,
         finished_at = now(), error_message = NULL, checked_at = now()
     WHERE id = $1`,
    [id],
  );
  void importShowcaseFile(orgId, id, criteria).catch(async (error: unknown) => {
    await query(`UPDATE pulls SET ferzl_status = $2 WHERE id = $1`, [
      id,
      `Файл скачан. Запись в реестр ещё не закончена: ${readableFailure(error)}`,
    ]);
  });
}

export async function reimportPull(user: SessionUser, id: string) {
  await ensureDb();
  assertRole(user, ["admin", "operator"]);
  const pull = await pullById(user, id);
  if (!pull?.hasCsv) throw new HttpError(409, "CSV ещё нет, записывать нечего.");
  await query(`UPDATE pulls SET error_message = NULL, ferzl_status = 'запись в реестр' WHERE id = $1`, [id]);
  const criteria = normalizeCriteria(pull.criteria);
  void importShowcaseFile(user.organizationId, id, criteria).catch(async (error: unknown) => {
    await query(`UPDATE pulls SET ferzl_status = $2 WHERE id = $1`, [
      id,
      `Файл скачан. Запись в реестр ещё не закончена: ${readableFailure(error)}`,
    ]);
  });
  return pullById(user, id);
}

async function importShowcaseFile(orgId: string, pullId: string, criteria: Criterion[]) {
  const { open } = await import("node:fs/promises");
  const fh = await open(showcaseCsvPath(pullId));
  const buf = Buffer.alloc(256 * 1024);
  let leftover = Buffer.alloc(0);
  let batch: ShowcaseRow[] = [];
  let total = 0;
  const flush = async () => {
    if (batch.length === 0) return;
    total += batch.length;
    const rows = batch;
    batch = [];
    await saveShowcase(orgId, pullId, rows);
    await query(`UPDATE pulls SET row_count = $2 WHERE id = $1`, [pullId, total]);
  };
  const take = async (line: Buffer) => {
    if (line.length === 0) return;
    try {
      const parsed = parseShowcaseCsv(decodeCsvBytes(line)).filter((row) => keepShowcaseRow(row, criteria));
      batch.push(...parsed);
    } catch {
      return;
    }
    if (batch.length >= 200) await flush();
  };
  try {
    while (true) {
      const { bytesRead } = await fh.read(buf, 0, buf.length, null);
      if (bytesRead === 0) break;
      const chunk = Buffer.concat([leftover, buf.subarray(0, bytesRead)]);
      let start = 0;
      for (let index = 0; index < chunk.length; index += 1) {
        if (chunk[index] !== 0x0a) continue;
        const end = index > start && chunk[index - 1] === 0x0d ? index - 1 : index;
        await take(chunk.subarray(start, end));
        start = index + 1;
      }
      leftover = Buffer.from(chunk.subarray(start));
    }
    if (leftover.length > 0) await take(leftover);
    await flush();
  } finally {
    await fh.close();
  }
}

async function runPull(
  user: SessionUser,
  dt: string,
  criteria: Criterion[],
  forceMock: boolean,
): Promise<Record<string, unknown>> {
  const config = runtimeConfig();
  const mode = forceMock || config.mode === "mock" ? "mock" : "live";
  if (mode === "live") {
    const active = await one<{ id: string }>(
      "SELECT id FROM pulls WHERE organization_id = $1 AND status = 'processing' LIMIT 1",
      [user.organizationId],
    );
    if (active) {
      throw new HttpError(
        409,
        "Уже есть запрос, который ФЕРЗЛ ещё считает. Новый он не примет, пока не закончит предыдущий. Это задание видно сверху на странице «Выгрузка» и после перезагрузки.",
      );
    }
  }
  const id = crypto.randomUUID();
  const externalRequestId = crypto.randomUUID();
  await query(
    `INSERT INTO pulls (
       id, organization_id, requested_by, kind, external_request_id, status, dt, criteria, mode
     ) VALUES ($1,$2,$3,'attach_showcase',$4,'processing',$5,$6::jsonb,$7)`,
    [id, user.organizationId, user.id, externalRequestId, dt, JSON.stringify(criteria), mode],
  );
  try {
    let rows: ShowcaseRow[];
    let opToken: string | null = null;
    if (mode === "mock") {
      rows = mockShowcase(dt, criteria);
    } else {
      const remote = remoteCriteria(criteria);
      if (remote.length === 0) {
        throw new Error(
          "В ФЕРЗЛ уходит только ОКАТО территории ТФОМС, для ХМАО это 71100. Код МО и код СМО отбираются из готового файла.",
        );
      }
      opToken = await startAttachView(externalRequestId, dt, remote);
      await query("UPDATE pulls SET op_token = $2 WHERE id = $1", [id, opToken]);
      const polled = await pollAttachView(externalRequestId, opToken);
      if (polled.status !== "COMPLETED" || !polled.payload?.length) {
        await query(
          `UPDATE pulls
           SET status = 'processing', ferzl_status = $2, checked_at = now(), error_message = NULL
           WHERE id = $1`,
          [id, polled.status],
        );
        return (await pullById(user, id))!;
      }
      await publishShowcase(user.organizationId, id, polled.payload, criteria);
      return (await pullById(user, id))!;
    }
    await saveShowcase(user.organizationId, id, rows);
    const persons = await fillPersons(
      user.organizationId,
      rows.map((row) => row.enp),
      mode,
      dt,
    );
    await query(
      `UPDATE pulls
       SET status = 'completed', row_count = $2, person_count = $3, finished_at = now(), error_message = NULL
       WHERE id = $1`,
      [id, rows.length, persons],
    );
  } catch (error) {
    const message = readableFailure(error);
    const previous = /предыдущ/i.test(message)
      ? await one<{ id: string }>(
          `SELECT id FROM pulls
           WHERE organization_id = $1 AND op_token IS NOT NULL AND id <> $2
           ORDER BY created_at DESC LIMIT 1`,
          [user.organizationId, id],
        )
      : null;
    const self = await one<{ op_token: string | null }>("SELECT op_token FROM pulls WHERE id = $1", [id]);
    if (self?.op_token && !previous) {
      await query(
        `UPDATE pulls SET status = 'processing', error_message = $2, checked_at = now(), finished_at = NULL WHERE id = $1`,
        [id, message],
      );
    } else {
      await query(
        `UPDATE pulls SET status = 'error', error_message = $2, finished_at = now() WHERE id = $1`,
        [id, message],
      );
    }
    if (previous) {
      await query(
        "UPDATE pulls SET status = 'processing', error_message = NULL, finished_at = NULL WHERE id = $1",
        [previous.id],
      );
      return continuePull(user, previous.id);
    }
  }
  return (await pullById(user, id))!;
}

export async function startPull(
  user: SessionUser,
  dtInput: string,
  criteriaInput: unknown,
): Promise<Record<string, unknown>> {
  await ensureDb();
  assertRole(user, ["admin", "operator"]);
  let dt: string;
  let criteria: Criterion[];
  try {
    dt = assertSnapshotDate(dtInput);
    criteria = normalizeCriteria(criteriaInput);
  } catch (error) {
    throw new HttpError(400, error instanceof Error ? error.message : "Неверные параметры витрины.");
  }
  return runPull(user, dt, criteria, false);
}

export async function continuePull(
  user: SessionUser,
  id: string,
): Promise<Record<string, unknown>> {
  await ensureDb();
  assertRole(user, ["admin", "operator"]);
  const pull = await one<{
    id: string;
    organization_id: string;
    external_request_id: string;
    op_token: string | null;
    status: string;
    mode: string;
    dt: string;
    criteria: unknown;
  }>("SELECT * FROM pulls WHERE id = $1 AND organization_id = $2", [id, user.organizationId]);
  if (!pull) throw new HttpError(404, "Выгрузка не найдена.");
  if (pull.status === "completed" || pull.status === "dismissed" || pull.mode !== "live" || !pull.op_token) {
    return (await pullById(user, id))!;
  }
  if (pull.status !== "processing") {
    await query(
      "UPDATE pulls SET status = 'processing', error_message = NULL, finished_at = NULL WHERE id = $1",
      [id],
    );
  }
  try {
    const polled = await pollAttachView(pull.external_request_id, pull.op_token);
    if (polled.status !== "COMPLETED" || !polled.payload?.length) {
      await query(
        `UPDATE pulls
         SET error_message = $2, status = $3, ferzl_status = $4, checked_at = now()
         WHERE id = $1`,
        [
          id,
          polled.status === "ERROR" ? polled.error || "Витрина завершилась с ошибкой." : null,
          polled.status === "ERROR" ? "error" : "processing",
          polled.status,
        ],
      );
      return (await pullById(user, id))!;
    }
    await publishShowcase(user.organizationId, id, polled.payload, normalizeCriteria(pull.criteria));
    return (await pullById(user, id))!;
  } catch (error) {
    const message = readableFailure(error);
    await query(
      `UPDATE pulls
       SET status = 'processing', error_message = $2, ferzl_status = $3, checked_at = now(), finished_at = NULL
       WHERE id = $1`,
      [
        id,
        message,
        /zip|literal|MTOM|архив/i.test(message)
          ? "файл пришёл, не прочитан"
          : /ViPNet|сервером токена|ETIMEDOUT|ECONN/i.test(message)
            ? "связи нет, ФЕРЗЛ не спрошен"
            : "ошибка опроса",
      ],
    );
  }
  return (await pullById(user, id))!;
}

function mapPull(row: Record<string, unknown>) {
  return {
    id: row.id,
    status: row.status,
    dt: row.dt,
    criteria: row.criteria,
    mode: row.mode,
    rowCount: row.row_count,
    personCount: row.person_count,
    error: row.error_message,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    checkedAt: row.checked_at,
    ferzlStatus: row.ferzl_status,
    hasOpToken: Boolean(row.op_token),
    kind: row.kind,
  };
}

export async function stopPull(user: SessionUser, id: string) {
  await ensureDb();
  assertRole(user, ["admin", "operator"]);
  const pull = await pullById(user, id);
  if (!pull) throw new HttpError(404, "Выгрузка не найдена.");
  if (pull.status !== "processing") return pull;
  await query(
    `UPDATE pulls
     SET status = 'stopped', finished_at = now(),
         error_message = $2
     WHERE id = $1`,
    [
      id,
      "Опрос на странице остановлен. В сервисе ТФОМС нет метода отмены: ФЕРЗЛ досчитает задание само и до этого не примет новое. «Проверить снова» узнает, закончилось ли оно.",
    ],
  );
  return (await pullById(user, id))!;
}

export async function resumePull(user: SessionUser, id: string) {
  await ensureDb();
  assertRole(user, ["admin", "operator"]);
  const pull = await one<{ status: string }>(
    "SELECT status FROM pulls WHERE id = $1 AND organization_id = $2",
    [id, user.organizationId],
  );
  if (!pull) throw new HttpError(404, "Выгрузка не найдена.");
  if (pull.status !== "stopped") return (await pullById(user, id))!;
  await query("UPDATE pulls SET status = 'processing', error_message = NULL, finished_at = NULL WHERE id = $1", [id]);
  return continuePull(user, id);
}

export async function dismissPull(user: SessionUser, id: string) {
  await ensureDb();
  assertRole(user, ["admin", "operator"]);
  const pull = await pullById(user, id);
  if (!pull) throw new HttpError(404, "Выгрузка не найдена.");
  if (pull.status === "processing") {
    throw new HttpError(409, "Это задание ещё считается. Сначала прекратите опрос.");
  }
  await query("UPDATE pulls SET status = 'dismissed' WHERE id = $1 AND organization_id = $2", [
    id,
    user.organizationId,
  ]);
  return { id, status: "dismissed" };
}

export async function listPulls(user: SessionUser) {
  await ensureDb();
  const rows = await query(
    `SELECT * FROM pulls
     WHERE organization_id = $1 AND status <> 'dismissed'
     ORDER BY created_at DESC LIMIT 30`,
    [user.organizationId],
  );
  return Promise.all(rows.map((row) => withFiles(mapPull(row))));
}

async function withFiles<T extends { id: unknown }>(pull: T) {
  return { ...pull, ...(await fileFlags(String(pull.id))) };
}

export async function pullById(user: SessionUser, id: string) {
  const row = await one<Record<string, unknown>>(
    "SELECT * FROM pulls WHERE id = $1 AND organization_id = $2",
    [id, user.organizationId],
  );
  return row ? withFiles(mapPull(row)) : null;
}

export async function listInsured(user: SessionUser, q: string, limit: number, offset: number) {
  await ensureDb();
  const like = `%${q.trim()}%`;
  const rows = await query(
    `SELECT * FROM insured_persons
     WHERE organization_id = $1
       AND ($2 = '%%' OR enp ILIKE $2 OR surname ILIKE $2 OR first_name ILIKE $2 OR patronymic ILIKE $2 OR oip ILIKE $2)
     ORDER BY surname NULLS LAST, first_name NULLS LAST, enp
     LIMIT $3 OFFSET $4`,
    [user.organizationId, like, limit, offset],
  );
  const total = await one<{ n: string }>(
    `SELECT count(*)::text AS n FROM insured_persons
     WHERE organization_id = $1
       AND ($2 = '%%' OR enp ILIKE $2 OR surname ILIKE $2 OR first_name ILIKE $2 OR patronymic ILIKE $2 OR oip ILIKE $2)`,
    [user.organizationId, like],
  );
  return { total: Number(total?.n ?? 0), items: rows.map(mapPerson) };
}

function mapPerson(row: Record<string, unknown>) {
  return {
    id: row.id,
    enp: row.enp,
    oip: row.oip,
    surname: row.surname,
    firstName: row.first_name,
    patronymic: row.patronymic,
    birthDay: row.birth_day,
    gender: row.gender,
    deathDate: row.death_date,
    policySeries: row.policy_series,
    policyNumber: row.policy_number,
    policyType: row.policy_type,
    policyStatus: row.policy_status,
    policyBegin: row.policy_begin,
    policyEnd: row.policy_end,
    smoCode: row.smo_code,
    smoName: row.smo_name,
    smoOgrn: row.smo_ogrn,
    insuranceOkato: row.insurance_okato,
    source: row.source,
    cardStatus: row.card_status,
    fetchedAt: row.fetched_at,
  };
}

export async function getInsured(user: SessionUser, id: string) {
  await ensureDb();
  const row = await one<Record<string, unknown>>(
    "SELECT * FROM insured_persons WHERE id = $1 AND organization_id = $2",
    [id, user.organizationId],
  );
  if (!row) return null;
  const attachments = await query(
    `SELECT * FROM attachments WHERE organization_id = $1 AND enp = $2 ORDER BY period_date DESC NULLS LAST, area_type`,
    [user.organizationId, row.enp],
  );
  return { person: mapPerson(row), attachments: attachments.map(mapAttachment) };
}

export async function identify(user: SessionUser, enp: string, dt: string) {
  await ensureDb();
  assertRole(user, ["admin", "operator"]);
  if (!/^\d{16}$/.test(enp)) throw new HttpError(400, "ЕНП — 16 цифр.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) {
    throw new HttpError(400, "Дата запроса — день случая, в формате ГГГГ-ММ-ДД.");
  }
  const config = runtimeConfig();
  if (config.mode === "mock") {
    const person = findFixture(enp);
    if (!person) throw new HttpError(404, "В учебном контуре такого ЕНП нет.");
    const id = await upsertPerson(user.organizationId, {
      enp: person.enp,
      oip: person.oip,
      surname: person.surname,
      firstName: person.firstName,
      patronymic: person.patronymic,
      birthDay: person.birthDay,
      gender: person.gender,
      policyType: person.policyType,
      policyStatus: person.policyStatus,
      smoCode: person.smoCode,
      smoName: person.smoName,
      smoOgrn: person.smoOgrn,
      insuranceOkato: person.smoOkato,
      source: "getPersonData",
      cardStatus: "учебная карточка",
    });
    return getInsured(user, id);
  }
  const card = await fetchPerson(enp, dt);
  const id = await upsertPerson(user.organizationId, {
    ...card,
    source: "getPersonData",
    cardStatus: "получена",
  });
  await savePersonAttachments(user.organizationId, card);
  return getInsured(user, id);
}

function mapAttachment(row: Record<string, unknown>) {
  return {
    id: row.id,
    enp: row.enp,
    source: row.source,
    periodDate: row.period_date,
    smoCode: row.smo_code,
    smoName: row.smo_name,
    smoOkato: row.smo_okato,
    gender: row.gender,
    age: row.age,
    moCode: row.mo_code,
    moId: row.mo_id,
    moName: row.mo_name,
    moTerritory: row.mo_territory,
    branchId: row.branch_id,
    depCode: row.dep_code,
    depKind: row.dep_kind,
    areaId: row.area_id,
    fundingType: row.funding_type,
    areaType: row.area_type,
    attachMethod: row.attach_method,
    dateBegin: row.date_begin,
    dateEnd: row.date_end,
    doctorId: row.doctor_id,
    doctorBegin: row.doctor_begin,
    attachStatus: row.attach_status,
    personName: [row.person_surname, row.person_first_name, row.person_patronymic]
      .filter((part) => typeof part === "string" && part)
      .join(" "),
  };
}

export async function listAttached(
  user: SessionUser,
  filters: { q?: string; period?: string; areaType?: string; method?: string; pullId?: string },
  limit: number,
  offset: number,
) {
  await ensureDb();
  const like = `%${(filters.q ?? "").trim()}%`;
  const values = [
    user.organizationId,
    filters.period || null,
    filters.areaType || null,
    filters.method || null,
    like,
    filters.pullId || null,
    limit,
    offset,
  ];
  const where = `a.organization_id = $1 AND a.source = 'showcase'
    AND ($2::date IS NULL OR a.period_date = $2::date)
    AND ($3::text IS NULL OR a.area_type = $3)
    AND ($4::text IS NULL OR a.attach_method = $4)
    AND ($5 = '%%' OR a.enp ILIKE $5 OR a.smo_name ILIKE $5 OR a.smo_code ILIKE $5 OR a.mo_code ILIKE $5 OR a.dep_kind ILIKE $5 OR p.surname ILIKE $5)
    AND ($6::uuid IS NULL OR a.pull_id = $6::uuid)`;
  const rows = await query(
    `SELECT a.*, p.surname AS person_surname, p.first_name AS person_first_name, p.patronymic AS person_patronymic
     FROM attachments a
     LEFT JOIN insured_persons p ON p.organization_id = a.organization_id AND p.enp = a.enp
     WHERE ${where}
     ORDER BY a.period_date DESC, a.enp, a.area_type
     LIMIT $7 OFFSET $8`,
    values,
  );
  const total = await one<{ n: string }>(
    `SELECT count(*)::text AS n FROM attachments a
     LEFT JOIN insured_persons p ON p.organization_id = a.organization_id AND p.enp = a.enp
     WHERE ${where}`,
    values.slice(0, 6),
  );
  return { total: Number(total?.n ?? 0), items: rows.map(mapAttachment) };
}

export async function overview(user: SessionUser) {
  await ensureDb();
  const org = await organization(user.organizationId);
  const insured = await one<{ n: string }>(
    "SELECT count(*)::text AS n FROM insured_persons WHERE organization_id = $1",
    [user.organizationId],
  );
  const attached = await one<{ n: string }>(
    "SELECT count(*)::text AS n FROM attachments WHERE organization_id = $1 AND source = 'showcase'",
    [user.organizationId],
  );
  const last = await one<Record<string, unknown>>(
    `SELECT * FROM pulls WHERE organization_id = $1 AND status = 'completed'
     ORDER BY finished_at DESC LIMIT 1`,
    [user.organizationId],
  );
  await warmToken();
  const config = runtimeConfig();
  const pd20 = pd20Status();
  return {
    organization: {
      name: org.name,
      moCode: org.mo_code,
      moOid: org.mo_oid,
      ogrn: org.ogrn,
      okato: org.okato,
    },
    insured: Number(insured?.n ?? 0),
    attached: Number(attached?.n ?? 0),
    lastPull: last ? mapPull(last) : null,
    integration: {
      mode: config.mode,
      contour: pd20.connected ? "prod" : config.contour,
      apiVersion: config.apiVersion,
      ptuzConfigured: Boolean(config.ptuzLogin && config.ptuzPassword),
      clientConfigured: Boolean(config.clientId && config.clientSecret),
      pd20,
    },
  };
}

export async function listUsers(user: SessionUser) {
  await ensureDb();
  assertRole(user, ["admin"]);
  return query<{
    id: string;
    login: string;
    full_name: string;
    role: string;
    active: boolean;
    created_at: string;
  }>(
    `SELECT id, login, full_name, role, active, created_at
     FROM users WHERE organization_id = $1 ORDER BY login`,
    [user.organizationId],
  );
}

export async function createUser(
  user: SessionUser,
  input: { login: string; password: string; fullName: string; role: string },
) {
  await ensureDb();
  assertRole(user, ["admin"]);
  const loginName = input.login.trim();
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(loginName)) {
    throw new HttpError(400, "Логин: 3–40 символов, латиница, цифры, точка, дефис.");
  }
  if (input.password.length < 8) throw new HttpError(400, "Пароль не короче 8 символов.");
  if (!["admin", "operator", "viewer"].includes(input.role)) {
    throw new HttpError(400, "Роль: admin, operator или viewer.");
  }
  const fullName = input.fullName.trim();
  if (fullName.length < 3) throw new HttpError(400, "Укажите ФИО.");
  try {
    const row = await one(
      `INSERT INTO users (id, organization_id, login, password_hash, full_name, role)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, login, full_name, role, active, created_at`,
      [
        crypto.randomUUID(),
        user.organizationId,
        loginName,
        hashPassword(input.password),
        fullName,
        input.role,
      ],
    );
    return row;
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && error.code === "23505") {
      throw new HttpError(409, "Такой логин уже есть.");
    }
    throw error;
  }
}

export async function probeNetwork() {
  const config = runtimeConfig();
  const targets =
    config.contour === "prod" || pd20Status().connected
      ? ["auth.ffoms.gov.ru:443", "client-iam.prod.pd20.foms.gtp:443"]
      : [
          "client-iam.gisoms-customer.test2.pd15.foms.mtp:443",
          "plat-auth.plat-platform.test2.pd15.sol.mtp:443",
        ];
  const results = [];
  for (const target of targets) {
    const [host, portText] = target.split(":");
    const started = Date.now();
    try {
      const dns = await import("node:dns/promises");
      const net = await import("node:net");
      const addresses = await dns.lookup(host, { all: true });
      await new Promise<void>((resolve, reject) => {
        const socket = net.connect({ host, port: Number(portText), timeout: 4000 }, () => {
          socket.end();
          resolve();
        });
        socket.on("error", reject);
        socket.on("timeout", () => {
          socket.destroy();
          reject(new Error("таймаут"));
        });
      });
      results.push({
        host,
        ok: true,
        addresses: addresses.map((item) => item.address),
        ms: Date.now() - started,
      });
    } catch (error) {
      results.push({
        host,
        ok: false,
        error: error instanceof Error ? error.message : "нет связи",
        ms: Date.now() - started,
      });
    }
  }
  return {
    contour: config.contour,
    note: "Проверка только сети. Логин и пароль ПТУЗ не отправляются.",
    results,
  };
}
