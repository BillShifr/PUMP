export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function rejectCrossSite(request: Request): Response | null {
  if (request.method === "GET" || request.method === "HEAD") return null;
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return null;
  if (!site) {
    const origin = request.headers.get("origin");
    if (origin && origin !== "null") return null;
  }
  return Response.json(
    { error: "Запрос отклонён: он пришёл с другого сайта." },
    { status: 403 },
  );
}
