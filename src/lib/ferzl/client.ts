import { Agent } from "undici";
import {
  appConfig,
  iamTokenUrl,
  liveCredentialsReady,
  moHost,
  moServiceUrl,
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
  parsePersonCard,
  showcaseFromSoap,
  soapFault,
  type PersonCard,
} from "./soap";

const PERSON_SOAP_ACTION = "http://ffoms.ru/services/tfoms/getLegalRepresentation";
const PD20_SOAP = "https://client-iam.prod.pd20.foms.gtp";
const insecureDispatcher = new Agent({ connect: { rejectUnauthorized: false } });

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
let namespaceCache = "";
let endpointCache = "";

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

export async function warmToken(): Promise<void> {
  const config = runtimeConfig();
  if (!liveCredentialsReady(config)) return;
  if (tokenState && tokenState.exp > Date.now() + 60_000) return;
  try {
    await accessToken(config);
    startupTokenError = "";
  } catch (error) {
    startupTokenError = error instanceof Error ? error.message : "токен не получен";
  }
}

export function pd20Status() {
  const config = runtimeConfig();
  const login = sessionCreds?.username || config.ptuzLogin;
  const connected = Boolean(login && tokenState && tokenState.exp > Date.now());
  return {
    connected,
    login,
    expiresAt: connected && tokenState ? new Date(tokenState.exp).toISOString() : null,
    tokenUrl: iamTokenUrl("prod"),
    soapHost: PD20_SOAP,
    apiVersion: config.apiVersion,
    error: connected ? "" : startupTokenError,
  };
}

function moEndpoint(config: AppConfig, service: string): string {
  return moServiceUrl(config.contour, config.apiVersion, service);
}

function personEndpoint(config: AppConfig): string {
  if (sessionCreds) {
    return `${PD20_SOAP}/erzl/api/t-foms/integration/ws/${config.apiVersion}/wsdl/mpiPersonInfoServiceWs`;
  }
  return personServiceUrl(config.contour, config.apiVersion);
}

function ferzlFetch(url: string, init: RequestInit): Promise<Response> {
  const options = init as RequestInit & { dispatcher?: Agent };
  if (process.env.FERZL_TLS_INSECURE === "1") options.dispatcher = insecureDispatcher;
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
    signal: AbortSignal.timeout(20_000),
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
    namespaceCache = "";
    endpointCache = "";
    return {
      expiresIn: Math.max(0, Math.round((state.exp - Date.now()) / 1000)),
      login: username,
      tokenUrl: iamTokenUrl("prod"),
      soapHost: PD20_SOAP,
    };
  } catch (error) {
    noteGrantFailure(error);
    if (error instanceof HttpError) throw error;
    const cause = error instanceof Error && "cause" in error && error.cause instanceof Error ? error.cause.message : "";
    const detail = `${error instanceof Error ? error.message : "сеть"} ${cause}`;
    if (/ENOTFOUND|EAI_AGAIN|getaddrinfo|Name or service not known/i.test(detail)) {
      throw new HttpError(
        502,
        "Имя auth.ffoms.gov.ru с этой машины не находится. Промышленный PD20 открывается из сети ViPNet. Пароль в ФОМС не отправлялся.",
      );
    }
    throw new HttpError(502, `PD20 не ответил: ${detail.trim()}`);
  }
}

export function forgetProd(): void {
  sessionCreds = null;
  tokenState = null;
  namespaceCache = "";
  endpointCache = "";
}

export async function accessToken(config = runtimeConfig()): Promise<string> {
  if (!liveCredentialsReady(config)) {
    throw new HttpError(409, "Введите client_id, client_secret, логин и пароль ПТУЗ в форме PD20.");
  }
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
  try {
    tokenState = await tokenRequest(config, {
      grant_type: "password",
      username: config.ptuzLogin,
      password: config.ptuzPassword,
    });
    failedGrants = 0;
    return tokenState.access;
  } catch (error) {
    noteGrantFailure(error);
    throw error;
  }
}

async function postSoap(
  config: AppConfig,
  service: string,
  xml: string,
  endpoint = moEndpoint(config, service),
): Promise<{ xml: string; parts: ReturnType<typeof parseMultipart> }> {
  const token = await accessToken(config);
  const url = endpoint;
  const response = await ferzlFetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "text/xml; charset=utf-8",
    },
    body: xml,
    signal: AbortSignal.timeout(60_000),
  });
  const buffer = new Uint8Array(await response.arrayBuffer());
  const type = response.headers.get("content-type") ?? "";
  const parts = type.includes("multipart/") ? parseMultipart(buffer, type) : [];
  const xmlText = parts.length
    ? new TextDecoder().decode(parts[0].body)
    : new TextDecoder().decode(buffer);
  if (!response.ok) {
    throw new HttpError(502, soapFault(xmlText) || `ФЕРЗЛ ответил HTTP ${response.status} на ${url}`);
  }
  const fault = soapFault(xmlText);
  if (/fault/i.test(xmlText) && fault) throw new HttpError(502, fault);
  return { xml: xmlText, parts };
}

const SHOWCASE_SERVICE = "mpiAsyncOperationsServiceWs";

export function showcaseCalls(cardOrigin: string, moOrigin: string): Array<{ endpoint: string; namespace: string }> {
  const versions = ["24.1.2", "26.2.2", "24.3.3", "26.2.3"];
  const service = SHOWCASE_SERVICE;
  const calls: Array<{ endpoint: string; namespace: string }> = [];
  for (const version of versions) {
    const namespace = `http://ffoms.ru/types/${version}/mpiAsyncOperationsSchema`;
    for (const origin of [cardOrigin, moOrigin]) {
      calls.push({
        endpoint: `${origin}/erzl/api/mo/ws/${version}/wsdl/${service}`,
        namespace,
      });
      calls.push({
        endpoint: `${origin}/erzl/api/mo/ws/${version}/${service}`,
        namespace,
      });
    }
    calls.push({
      endpoint: `${cardOrigin}/erzl/api/t-foms/integration/ws/${version}/wsdl/${service}`,
      namespace,
    });
  }
  return calls;
}

async function postShowcase(
  config: AppConfig,
  build: (namespace: string) => string,
): Promise<{ xml: string; parts: ReturnType<typeof parseMultipart> }> {
  if (namespaceCache && endpointCache) {
    return postSoap(config, SHOWCASE_SERVICE, build(namespaceCache), endpointCache);
  }
  const failures: string[] = [];
  for (const call of showcaseCalls(PD20_SOAP, moHost(config.contour))) {
    const token = await accessToken(config);
    const response = await ferzlFetch(call.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "text/xml; charset=utf-8",
      },
      body: build(call.namespace),
      redirect: "manual",
      signal: AbortSignal.timeout(12_000),
    });
    const buffer = new Uint8Array(await response.arrayBuffer());
    const type = response.headers.get("content-type") ?? "";
    const parts = type.includes("multipart/") ? parseMultipart(buffer, type) : [];
    const xmlText = parts.length
      ? new TextDecoder().decode(parts[0].body)
      : new TextDecoder().decode(buffer);
    if (response.status === 404) {
      failures.push(`404 ${call.endpoint}`);
      continue;
    }
    namespaceCache = call.namespace;
    endpointCache = call.endpoint;
    if (!response.ok) {
      throw new HttpError(502, soapFault(xmlText) || `ФЕРЗЛ ответил HTTP ${response.status} на ${call.endpoint}`);
    }
    const fault = soapFault(xmlText);
    if (/fault/i.test(xmlText) && fault) throw new HttpError(502, fault);
    return { xml: xmlText, parts };
  }
  throw new HttpError(502, `Витрина не найдена: ${failures.join("; ")}`);
}

export async function startAttachView(
  externalRequestId: string,
  dt: string,
  criteria: Criterion[],
  config = runtimeConfig(),
): Promise<string> {
  const response = await postShowcase(config, (namespace) =>
    buildAttachStart(namespace, externalRequestId, dt, criteria),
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
): Promise<{ status: string; csv: string | null; error: string }> {
  const response = await postShowcase(config, (namespace) =>
    buildAttachPoll(namespace, externalRequestId, opToken),
  );
  const status = localText(response.xml, "processingStatus") || "PROCESSING";
  const error = localText(response.xml, "message");
  if (status === "ERROR") return { status, csv: null, error: error || "Витрина завершилась с ошибкой." };
  if (status !== "COMPLETED") return { status, csv: null, error: "" };
  return { status, csv: showcaseFromSoap(response.xml, response.parts), error: "" };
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
  namespaceCache = "";
  endpointCache = "";
}
