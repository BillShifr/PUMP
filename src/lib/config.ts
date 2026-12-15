export type Contour = "int" | "prod";
export type FerzlMode = "mock" | "live";

export type AppConfig = {
  databaseUrl: string;
  mode: FerzlMode;
  contour: Contour;
  apiVersion: string;
  clientId: string;
  clientSecret: string;
  ptuzLogin: string;
  ptuzPassword: string;
  soapNs: string;
  identifyLimit: number;
  cookieSecure: boolean;
};

export function appConfig(): AppConfig {
  const contour: Contour = process.env.FERZL_CONTOUR === "prod" ? "prod" : "int";
  const limit = Number(process.env.FERZL_IDENTIFY_LIMIT ?? "200");
  const clientId = process.env.FERZL_CLIENT_ID ?? "";
  const clientSecret = process.env.FERZL_CLIENT_SECRET ?? "";
  const ptuzLogin = process.env.FERZL_PTUZ_LOGIN ?? "";
  const ptuzPassword = process.env.FERZL_PTUZ_PASSWORD ?? "";
  const credentialsReady = Boolean(clientId && clientSecret && ptuzLogin && ptuzPassword);
  const mode: FerzlMode =
    process.env.FERZL_MODE === "live" || (process.env.FERZL_MODE !== "mock" && credentialsReady)
      ? "live"
      : "mock";
  return {
    databaseUrl: process.env.DATABASE_URL ?? "",
    mode,
    contour,
    apiVersion: process.env.FERZL_API_VERSION ?? "26.2.3",
    clientId,
    clientSecret,
    ptuzLogin,
    ptuzPassword,
    soapNs: process.env.FERZL_SOAP_NS ?? "",
    identifyLimit: Number.isFinite(limit) && limit > 0 ? limit : 200,
    cookieSecure: process.env.FERZL_COOKIE_SECURE === "1",
  };
}

export function iamTokenUrl(contour: Contour): string {
  return contour === "prod"
    ? "https://auth.ffoms.gov.ru/auth/realms/FomsAuth/protocol/openid-connect/token"
    : "https://plat-auth.plat-platform.test2.pd15.sol.mtp/auth/realms/FomsAuth/protocol/openid-connect/token";
}

export function moServiceUrl(
  contour: Contour,
  version: string,
  service: string,
): string {
  const host =
    contour === "prod"
      ? "https://ferzl.ffoms.gov.ru"
      : "https://client-iam.gisoms-customer.test2.pd15.foms.mtp";
  return `${host}/erzl/api/mo/ws/${version}/${service}`;
}

export function liveCredentialsReady(config: AppConfig): boolean {
  return Boolean(
    config.clientId &&
      config.clientSecret &&
      config.ptuzLogin &&
      config.ptuzPassword,
  );
}
