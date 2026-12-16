import { lookup } from "node:dns/promises";
import { Agent } from "undici";
import {
  appConfig,
  iamTokenUrl,
  liveCredentialsReady,
  moHost,
  personServiceUrl,
  type AppConfig,
} from "../config";
import { HttpError } from "../guard";
import type { Criterion } from "../domain";
import {
  buildAttachPoll,
  buildAttachStart,
  buildTfomsPersonData,
  localText,
  parseMultipart,
  soapPart,
  contentBytes,
  parsePersonCard,
  soapFault,
  type PersonCard,
} from "./soap";

const PERSON_SOAP_ACTION = "http://ffoms.ru/services/tfoms/getLegalRepresentation";
const PD20_SOAP = "https://client-iam.prod.pd20.foms.gtp";
let ferzlDispatcher: Agent | null = null;
let ferzlDispatcherInsecure: boolean | null = null;

function dispatcher(): Agent {
  const insecure = process.env.FERZL_TLS_INSECURE === "1";
  if (!ferzlDispatcher || ferzlDispatcherInsecure !== insecure) {
    ferzlDispatcher = new Agent({
      connect: { rejectUnauthorized: !insecure, family: 4 },
      connectTimeout: 45_000,
      headersTimeout: 60_000,
      bodyTimeout: 180_000,
    });
    ferzlDispatcherInsecure = insecure;
  }
  return ferzlDispatcher;
}

export function errorChain(error: unknown): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  let current = error;
  while (current instanceof Error && !seen.has(current)) {
    seen.add(current);
    if (current.message && current.message !== "fetch failed") parts.push(current.message);
    current = "cause" in current ? current.cause : undefined;
  }
  return parts.join(" ") || "сеть не ответила";
}

export async function explainNetwork(error: unknown): Promise<string> {
  const text = errorChain(error);
  if (!/auth\.ffoms\.gov\.ru|ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(text)) return text;
  try {
    const found = await lookup("auth.ffoms.gov.ru", { family: 4 });
    return `${text} С этой машины имя auth.ffoms.gov.ru смотрит на ${found.address}. ViPNet Client должен быть запущен: в другом окне PowerShell выполните Test-NetConnection ${found.address} -Port 443.`;
  } catch {
    return `${text} Имя auth.ffoms.gov.ru с этой машины не разрешается. ViPNet Client должен быть запущен.`;
  }
}

type TokenState = { access: string; refresh: string; exp: number };

type SessionCreds = {
  clientId: string;
  clientSecret: string;
  username: string;
  password: string;
};

let tokenState: TokenState | null = null;
let sessionCreds: SessionCreds | null = null;
let failedGrants = 0;
type ShowcaseCall = {
  endpoint: string;
  version: string;
  shape: "tfoms" | "mo";
};

let showcaseCache: ShowcaseCall | null = null;

export function runtimeConfig(): AppConfig {
  const config = appConfig();
  if (!sessionCreds) return config;
  return {
    ...config,
    mode: "live",
    contour: "prod",
    clientId: sessionCreds.clientId,
    clientSecret: sessionCreds.clientSecret,
    ptuzLogin: sessionCreds.username,
    ptuzPassword: sessionCreds.password,
  };
}

let startupTokenError = "";
let warmAttemptAt = 0;
let tokenFlight: Promise<string> | null = null;

export async function warmToken(): Promise<void> {
  const config = runtimeConfig();
  if (!liveCredentialsReady(config)) return;
  if (tokenState && tokenState.exp > Date.now() + 60_000) return;
  if (startupTokenError && Date.now() - warmAttemptAt < 20_000) return;
  warmAttemptAt = Date.now();
  try {
    await accessToken(config);
    startupTokenError = "";
  } catch (error) {
    startupTokenError = error instanceof HttpError ? error.message : await explainNetwork(error);
  }
}

export function pd20Status() {
  const config = runtimeConfig();
  const login = sessionCreds?.username || config.ptuzLogin;
  const configured = liveCredentialsReady(config);
  const connected = Boolean(login && tokenState && tokenState.exp > Date.now());
  return {
    connected,
    configured,
    login,
    expiresAt: connected && tokenState ? new Date(tokenState.exp).toISOString() : null,
    tokenUrl: iamTokenUrl("prod"),
    soapHost: PD20_SOAP,
    apiVersion: config.apiVersion,
    error: connected ? "" : startupTokenError,
  };
}

function personEndpoint(config: AppConfig): string {
  if (sessionCreds) {
    return `${PD20_SOAP}/erzl/api/t-foms/integration/ws/${config.apiVersion}/wsdl/mpiPersonInfoServiceWs`;
  }
  return personServiceUrl(config.contour, config.apiVersion);
}

function ferzlFetch(url: string, init: RequestInit): Promise<Response> {
  const options = init as RequestInit & { dispatcher?: Agent };
  options.dispatcher = dispatcher();
  return fetch(url, options);
}

async function tokenRequest(config: AppConfig, fields: Record<string, string>): Promise<TokenState> {
  const response = await ferzlFetch(iamTokenUrl(config.contour), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: fields.grant_type,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      ...fields,
    }),
    signal: AbortSignal.timeout(45_000),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!response.ok || !payload.access_token) {
    const description = payload.error_description || payload.error || `HTTP ${response.status}`;
    if (payload.error === "invalid_grant" && /disabled/i.test(description)) {
      throw new HttpError(
        502,
        "ПТУЗ отклонена: пароль старше 60 дней, учётная запись отключена. Смените пароль по инструкции ФОМС и остановите повторные попытки.",
      );
    }
    const code = payload.error || "http";
    throw new HttpError(502, `IAM не выдал токен (${code}): ${description}`);
  }
  return {
    access: payload.access_token,
    refresh: payload.refresh_token ?? "",
    exp: Date.now() + (payload.expires_in ?? 300) * 1000,
  };
}

function grantStopped(): HttpError {
  return new HttpError(
    429,
    "Повторный вход ПТУЗ остановлен. Три ошибки подряд блокируют техническую учётку на 30 минут, и каждая новая попытка продлевает блок.",
  );
}

function noteGrantFailure(error: unknown): void {
  if (!(error instanceof HttpError)) return;
  if (/ПТУЗ отклонена/.test(error.message)) {
    failedGrants = 2;
    return;
  }
  if (/\(invalid_grant\)/.test(error.message)) failedGrants += 1;
}

export async function connectProd(input: {
  clientId: string;
  clientSecret: string;
  username: string;
  password: string;
}): Promise<{ expiresIn: number; login: string; tokenUrl: string; soapHost: string }> {
  const clientId = input.clientId.trim();
  const clientSecret = input.clientSecret.trim();
  const username = input.username.trim();
  const password = input.password.trim();
  if (!clientId || !clientSecret || !username || !password) {
    throw new HttpError(400, "Нужны client_id, client_secret, логин и пароль.");
  }
  if ([clientId, clientSecret, username, password].some((value) => value.length > 256)) {
    throw new HttpError(400, "Каждое поле не длиннее 256 символов.");
  }
  if (failedGrants >= 2) throw grantStopped();
  const config: AppConfig = {
    ...appConfig(),
    mode: "live",
    contour: "prod",
    clientId,
    clientSecret,
    ptuzLogin: username,
    ptuzPassword: password,
  };
  try {
    const state = await tokenRequest(config, {
      grant_type: "password",
      username,
      password,
    });
    sessionCreds = { clientId, clientSecret, username, password };
    tokenState = state;
    failedGrants = 0;
    showcaseCache = null;
    return {
      expiresIn: Math.max(0, Math.round((state.exp - Date.now()) / 1000)),
      login: username,
      tokenUrl: iamTokenUrl("prod"),
      soapHost: PD20_SOAP,
    };
  } catch (error) {
    noteGrantFailure(error);
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, `PD20 не ответил: ${await explainNetwork(error)}`);
  }
}

export async function retryStartup(): Promise<{ expiresIn: number; login: string; tokenUrl: string; soapHost: string }> {
  const config = runtimeConfig();
  if (!liveCredentialsReady(config)) {
    throw new HttpError(409, "Учётка со старта не задана. Остановите окно и снова запустите start.ps1.");
  }
  tokenState = null;
  startupTokenError = "";
  warmAttemptAt = 0;
  await accessToken(config);
  startupTokenError = "";
  const expiresAt = pd20Status().expiresAt;
  return {
    expiresIn: expiresAt ? Math.max(0, Math.round((Date.parse(expiresAt) - Date.now()) / 1000)) : 0,
    login: config.ptuzLogin,
    tokenUrl: iamTokenUrl("prod"),
    soapHost: PD20_SOAP,
  };
}

export function forgetProd(): void {
  sessionCreds = null;
  tokenState = null;
  showcaseCache = null;
}

export async function accessToken(config = runtimeConfig()): Promise<string> {
  if (!liveCredentialsReady(config)) {
    throw new HttpError(409, "Введите client_id, client_secret, логин и пароль ПТУЗ в форме PD20.");
  }
  if (tokenState && tokenState.exp > Date.now() + 5 * 60_000) return tokenState.access;
  if (!tokenFlight) {
    tokenFlight = requestAccess(config).finally(() => {
      tokenFlight = null;
    });
  }
  return tokenFlight;
}

async function requestAccess(config: AppConfig): Promise<string> {
  if (tokenState && tokenState.exp > Date.now() + 5 * 60_000) return tokenState.access;
  if (tokenState?.refresh) {
    try {
      tokenState = await tokenRequest(config, {
        grant_type: "refresh_token",
        refresh_token: tokenState.refresh,
      });
      failedGrants = 0;
      return tokenState.access;
    } catch {
      tokenState = null;
    }
  }
  if (failedGrants >= 2) throw grantStopped();
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      tokenState = await tokenRequest(config, {
        grant_type: "password",
        username: config.ptuzLogin,
        password: config.ptuzPassword,
      });
      failedGrants = 0;
      return tokenState.access;
    } catch (error) {
      lastError = error;
      noteGrantFailure(error);
      if (error instanceof HttpError) throw error;
      if (attempt === 0 && /ETIMEDOUT|ECONNRESET|ECONNREFUSED/i.test(errorChain(error))) continue;
      break;
    }
  }
  const detail = errorChain(lastError);
  if (/ETIMEDOUT|ECONNRESET|ECONNREFUSED/i.test(detail)) {
    throw new HttpError(
      502,
      "Нет связи с сервером токена auth.ffoms.gov.ru, адрес 172.20.47.214:443. ViPNet не ответил. Задание в ФЕРЗЛ не менялось, файл не запрашивался.",
    );
  }
  throw new HttpError(502, `Сервер токена не ответил: ${detail}`);
}

const SHOWCASE_SERVICE = "mpiAsyncOperationsServiceWs";

function tfomsCall(origin: string, version: string): ShowcaseCall {
  return {
    endpoint: `${origin}/erzl/api/t-foms/integration/ws/${version}/wsdl/${SHOWCASE_SERVICE}`,
    version,
    shape: "tfoms",
  };
}

export function showcaseCalls(cardOrigin: string, moOrigin: string): ShowcaseCall[] {
  return [
    tfomsCall(cardOrigin, "24.1.2"),
    tfomsCall(cardOrigin, "24.2.6"),
    tfomsCall(moOrigin, "24.2.6"),
    tfomsCall(moOrigin, "24.1.2"),
    {
      endpoint: `${moOrigin}/erzl/api/mo/ws/26.2.2/${SHOWCASE_SERVICE}`,
      version: "26.2.2",
      shape: "mo",
    },
  ];
}

function showcaseAction(call: ShowcaseCall, method: "start" | "poll"): string {
  const who = call.shape === "mo" ? "mo" : "tfoms";
  const name = method === "start" ? "getViewDataAttachStart" : "getViewDataAttachPoll";
  return `http://ffoms.ru/services/${who}/${name}`;
}

function briefBody(xmlText: string): string {
  return xmlText.replace(/\s+/g, " ").trim().slice(0, 220);
}

async function postShowcase(
  config: AppConfig,
  method: "start" | "poll",
  build: (call: ShowcaseCall) => string,
): Promise<{ xml: string; parts: ReturnType<typeof parseMultipart> }> {
  const calls = showcaseCache ? [showcaseCache] : showcaseCalls(PD20_SOAP, moHost(config.contour));
  const failures: string[] = [];
  for (const call of calls) {
    const token = await accessToken(config);
    let response: Response;
    try {
      response = await ferzlFetch(call.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "text/xml; charset=utf-8",
        SOAPAction: `"${showcaseAction(call, method)}"`,
      },
      body: build(call),
      signal: AbortSignal.timeout(90_000),
    });
    } catch (error) {
      throw new HttpError(502, `Сервис витрины не ответил (${call.endpoint}): ${errorChain(error)}`);
    }
    const buffer = new Uint8Array(await response.arrayBuffer());
    const type = response.headers.get("content-type") ?? "";
    const parts = parseMultipart(buffer, type);
    const xmlSource = soapPart(parts);
    if (/multipart/i.test(type) && parts.length === 0) {
      throw new HttpError(
        502,
        `ФЕРЗЛ прислал вложение, но части не разобраны. Content-Type: ${type.slice(0, 240)}`,
      );
    }
    const xmlText = xmlSource
      ? new TextDecoder().decode(xmlSource.body)
      : new TextDecoder().decode(buffer);
    if (response.status === 404) {
      failures.push(`404 ${call.endpoint} ${briefBody(xmlText)}`);
      showcaseCache = null;
      continue;
    }
    showcaseCache = call;
    if (!response.ok) {
      const detail = soapFault(xmlText) || briefBody(xmlText);
      throw new HttpError(502, `ФЕРЗЛ ответил HTTP ${response.status} на ${call.endpoint}. ${detail}`);
    }
    const fault = soapFault(xmlText);
    if (/fault/i.test(xmlText) && fault) throw new HttpError(502, fault);
    return { xml: xmlText, parts };
  }
  throw new HttpError(502, `Витрина не найдена. ${failures.join(" | ")}`);
}

export async function startAttachView(
  externalRequestId: string,
  dt: string,
  criteria: Criterion[],
  config = runtimeConfig(),
): Promise<string> {
  if (criteria.length === 0) {
    throw new HttpError(
      400,
      "Схема ТФОМС требует хотя бы один критерий: ОКАТО СМО, ОКАТО МО, код МО или код СМО. Профиль area_type в этой схеме нет.",
    );
  }
  const response = await postShowcase(config, "start", (call) =>
    buildAttachStart(call.version, externalRequestId, dt, criteria, call.shape),
  );
  const token = localText(response.xml, "opToken");
  if (!token) {
    const error = localText(response.xml, "message");
    throw new HttpError(502, error || "ФЕРЗЛ не вернул opToken витрины прикреплений.");
  }
  return token;
}

export async function pollAttachView(
  externalRequestId: string,
  opToken: string,
  config = runtimeConfig(),
): Promise<{ status: string; payload: Uint8Array | null; error: string }> {
  const response = await postShowcase(config, "poll", (call) =>
    buildAttachPoll(call.version, externalRequestId, opToken),
  );
  const status = localText(response.xml, "processingStatus") || "PROCESSING";
  const error = localText(response.xml, "message");
  if (status === "ERROR") return { status, payload: null, error: error || "Витрина завершилась с ошибкой." };
  if (status !== "COMPLETED") return { status, payload: null, error: "" };
  return { status, payload: contentBytes(response.xml, response.parts), error: "" };
}

export async function fetchPerson(
  enp: string,
  dt: string,
  config = runtimeConfig(),
): Promise<PersonCard> {
  const token = await accessToken(config);
  const xml = buildTfomsPersonData(config.apiVersion, crypto.randomUUID(), enp, dt);
  const response = await ferzlFetch(personEndpoint(config), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "text/xml; charset=utf-8",
      SOAPAction: `"${PERSON_SOAP_ACTION}"`,
    },
    body: xml,
    signal: AbortSignal.timeout(30_000),
  });
  const xmlText = await response.text();
  if (!response.ok) {
    throw new HttpError(502, soapFault(xmlText) || `ФЕРЗЛ ответил HTTP ${response.status}`);
  }
  const fault = soapFault(xmlText);
  if (/fault/i.test(xmlText) && fault) throw new HttpError(502, fault);
  const error = localText(xmlText, "message");
  const card = parsePersonCard(xmlText, enp);
  if (!card.oip && !card.surname && error) throw new HttpError(502, error);
  return card;
}

export function resetTokenCache(): void {
  sessionCreds = null;
  tokenState = null;
  failedGrants = 0;
  showcaseCache = null;
}
