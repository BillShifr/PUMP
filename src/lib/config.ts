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
    apiVersion: process.env.FERZL_API_VERSION ?? "24.1.2",
    clientId,
    clientSecret,
    ptuzLogin,
    ptuzPassword,
    soapNs: process.env.FERZL_SOAP_NS ?? "",
    identifyLimit: Number.isFinite(limit) && limit > 0 ? limit : 200,
  };
}

export function soapOrigin(_contour: Contour, fallback: string): string {
  const override = process.env.FERZL_SOAP_HOST?.trim().replace(/\/$/, "");
  return override || fallback;
}

export function iamTokenUrl(contour: Contour): string {
  return contour === "prod"
    ? "https://auth.ffoms.gov.ru/auth/realms/FomsAuth/protocol/openid-connect/token"
    : "https://plat-auth.plat-platform.test2.pd15.sol.mtp/auth/realms/FomsAuth/protocol/openid-connect/token";
}

export function personServiceUrl(contour: Contour, version: string): string {
  const override = process.env.FERZL_PERSON_URL?.trim();
  if (override) return override;
  const host = soapOrigin(
    contour,
    contour === "prod"
      ? "https://client-iam.prod.pd20.foms.gtp"
      : "https://client-iam.gisoms-customer.test2.pd15.foms.mtp",
  );
  return `${host}/erzl/api/t-foms/integration/ws/${version}/wsdl/mpiPersonInfoServiceWs`;
}

export function moHost(contour: Contour): string {
  const override = process.env.FERZL_MO_HOST?.trim().replace(/\/$/, "");
  if (override) return override;
  return contour === "prod"
    ? "https://ferzl.ffoms.gov.ru"
    : "https://client-iam.gisoms-customer.test2.pd15.foms.mtp";
}

export function moServiceUrl(contour: Contour, version: string, service: string): string {
  return `${moHost(contour)}/erzl/api/mo/ws/${version}/${service}`;
}

export function liveCredentialsReady(config: AppConfig): boolean {
  return Boolean(
    config.clientId &&
      config.clientSecret &&
      config.ptuzLogin &&
      config.ptuzPassword,
  );
}
