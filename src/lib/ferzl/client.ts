import {
  appConfig,
  iamTokenUrl,
  liveCredentialsReady,
  moServiceUrl,
  type AppConfig,
} from "../config";
import { HttpError } from "../guard";
import type { Criterion } from "../domain";
import {
  buildAttachPoll,
  buildAttachStart,
  buildGetPersonData,
  localText,
  parseMultipart,
  parsePersonCard,
  showcaseFromSoap,
  soapFault,
  targetNamespace,
  type PersonCard,
} from "./soap";

type TokenState = { access: string; refresh: string; exp: number };

let tokenState: TokenState | null = null;
let failedGrants = 0;
let namespaceCache = "";

function basicAuth(clientId: string, clientSecret: string): string {
  return Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
}

async function tokenRequest(config: AppConfig, body: URLSearchParams): Promise<TokenState> {
  const response = await fetch(iamTokenUrl(config.contour), {
    method: "POST",
    headers: {
      Authorization: `Basic ${basicAuth(config.clientId, config.clientSecret)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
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
    throw new HttpError(502, `IAM не выдал токен: ${description}`);
  }
  return {
    access: payload.access_token,
    refresh: payload.refresh_token ?? "",
    exp: Date.now() + (payload.expires_in ?? 300) * 1000,
  };
}

export async function accessToken(config = appConfig()): Promise<string> {
  if (!liveCredentialsReady(config)) {
    throw new HttpError(
      409,
      "Для живого контура нужны FERZL_CLIENT_ID, FERZL_CLIENT_SECRET, FERZL_PTUZ_LOGIN и FERZL_PTUZ_PASSWORD. Пароль ПТУЗ в интерфейс не вводится.",
    );
  }
  if (tokenState && tokenState.exp > Date.now() + 30_000) return tokenState.access;
  if (tokenState?.refresh) {
    try {
      tokenState = await tokenRequest(
        config,
        new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: tokenState.refresh,
        }),
      );
      failedGrants = 0;
      return tokenState.access;
    } catch {
      tokenState = null;
    }
  }
  if (failedGrants >= 2) {
    throw new HttpError(
      429,
      "Повторный вход ПТУЗ остановлен. Три ошибки подряд блокируют техническую учётку на 30 минут, и каждая новая попытка продлевает блок.",
    );
  }
  failedGrants += 1;
  tokenState = await tokenRequest(
    config,
    new URLSearchParams({
      grant_type: "password",
      username: config.ptuzLogin,
      password: config.ptuzPassword,
    }),
  );
  failedGrants = 0;
  return tokenState.access;
}

async function postSoap(
  config: AppConfig,
  service: string,
  xml: string,
): Promise<{ xml: string; parts: ReturnType<typeof parseMultipart> }> {
  const token = await accessToken(config);
  const url = moServiceUrl(config.contour, config.apiVersion, service);
  const response = await fetch(url, {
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
    throw new HttpError(502, soapFault(xmlText) || `ФЕРЗЛ ответил HTTP ${response.status}`);
  }
  const fault = soapFault(xmlText);
  if (/fault/i.test(xmlText) && fault) throw new HttpError(502, fault);
  return { xml: xmlText, parts };
}

export async function serviceNamespace(config: AppConfig, service: string): Promise<string> {
  if (config.soapNs) return config.soapNs;
  if (namespaceCache) return namespaceCache;
  const endpoint = moServiceUrl(config.contour, config.apiVersion, service);
  const token = await accessToken(config);
  const candidates = [
    `${endpoint}?wsdl`,
    endpoint.replace(/\/([^/]+)$/, "/wsdl/$1.wsdl"),
  ];
  for (const url of candidates) {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) continue;
    const text = await response.text();
    if (!text.includes("targetNamespace")) continue;
    namespaceCache = targetNamespace(text);
    return namespaceCache;
  }
  throw new HttpError(
    502,
    "Не удалось прочитать targetNamespace из WSDL. Задайте FERZL_SOAP_NS по WSDL вашей версии API.",
  );
}

export async function startAttachView(
  externalRequestId: string,
  dt: string,
  criteria: Criterion[],
  config = appConfig(),
): Promise<string> {
  const namespace = await serviceNamespace(config, "mpiAsyncOperationsServiceWs");
  const xml = buildAttachStart(namespace, externalRequestId, dt, criteria);
  const response = await postSoap(config, "mpiAsyncOperationsServiceWs", xml);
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
  config = appConfig(),
): Promise<{ status: string; csv: string | null; error: string }> {
  const namespace = await serviceNamespace(config, "mpiAsyncOperationsServiceWs");
  const xml = buildAttachPoll(namespace, externalRequestId, opToken);
  const response = await postSoap(config, "mpiAsyncOperationsServiceWs", xml);
  const status = localText(response.xml, "processingStatus") || "PROCESSING";
  const error = localText(response.xml, "message");
  if (status === "ERROR") return { status, csv: null, error: error || "Витрина завершилась с ошибкой." };
  if (status !== "COMPLETED") return { status, csv: null, error: "" };
  return { status, csv: showcaseFromSoap(response.xml, response.parts), error: "" };
}

export async function fetchPerson(
  enp: string,
  config = appConfig(),
): Promise<PersonCard> {
  const namespace = await serviceNamespace(config, "mpiPersonInfoServiceWs");
  const xml = buildGetPersonData(namespace, crypto.randomUUID(), enp);
  const response = await postSoap(config, "mpiPersonInfoServiceWs", xml);
  const error = localText(response.xml, "message");
  const card = parsePersonCard(response.xml, enp);
  if (!card.oip && !card.surname && error) {
    throw new HttpError(502, error);
  }
  return card;
}

export function resetTokenCache(): void {
  tokenState = null;
  failedGrants = 0;
  namespaceCache = "";
}
