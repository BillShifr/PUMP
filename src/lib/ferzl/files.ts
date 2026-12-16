import { createWriteStream } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { Unzip, UnzipInflate } from "fflate";

export function showcaseDir(): string {
  return path.join(process.cwd(), "data", "showcases");
}

export function showcaseZipPath(id: string): string {
  return path.join(showcaseDir(), `${id}.zip`);
}

export function showcaseCsvPath(id: string): string {
  return path.join(showcaseDir(), `${id}.csv`);
}

export async function fileFlags(id: string): Promise<{ hasZip: boolean; hasCsv: boolean; zipBytes: number; csvBytes: number }> {
  const zip = await stat(showcaseZipPath(id)).catch(() => null);
  const csv = await stat(showcaseCsvPath(id)).catch(() => null);
  return {
    hasZip: Boolean(zip && zip.size > 0),
    hasCsv: Boolean(csv && csv.size > 0),
    zipBytes: zip?.size ?? 0,
    csvBytes: csv?.size ?? 0,
  };
}

export async function storeShowcasePayload(id: string, bytes: Uint8Array): Promise<{ zipBytes: number; csvBytes: number }> {
  await mkdir(showcaseDir(), { recursive: true });
  const zipPath = showcaseZipPath(id);
  const csvPath = showcaseCsvPath(id);
  await new Promise<void>((resolve, reject) => {
    const file = createWriteStream(zipPath);
    file.on("error", reject);
    file.end(Buffer.from(bytes), () => resolve());
  });
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    await new Promise<void>((resolve, reject) => {
      const file = createWriteStream(csvPath);
      file.on("error", reject);
      file.end(Buffer.from(bytes), () => resolve());
    });
    return { zipBytes: 0, csvBytes: bytes.length };
  }
  const csvBytes = await new Promise<number>((resolve, reject) => {
    let settled = false;
    let size = 0;
    let opened = false;
    let saw = false;
    let chain = Promise.resolve();
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(size);
    };
    const out = createWriteStream(csvPath);
    out.on("error", (error) => finish(error));
    const unzip = new Unzip();
    unzip.register(UnzipInflate);
    unzip.onfile = (file) => {
      saw = true;
      const take = !opened && (file.name.toLowerCase().endsWith(".csv") || file.name.length > 0);
      if (take) opened = true;
      file.ondata = (error, data, final) => {
        if (error) {
          finish(error);
          return;
        }
        if (!take) return;
        size += data.length;
        chain = chain.then(
          () =>
            new Promise<void>((done, fail) => {
              const next = () => (final ? out.end(() => done()) : done());
              if (data.length === 0) next();
              else out.write(Buffer.from(data), (writeError) => (writeError ? fail(writeError) : next()));
            }),
        ).then(
          () => {
            if (final) finish();
          },
          (writeError: Error) => finish(writeError),
        );
      };
      file.start();
    };
    try {
      unzip.push(bytes, true);
      if (!saw) finish(new Error("В архиве нет CSV."));
    } catch (error) {
      finish(error instanceof Error ? error : new Error("Архив витрины не распаковался."));
    }
  });
  return { zipBytes: bytes.length, csvBytes };
}
