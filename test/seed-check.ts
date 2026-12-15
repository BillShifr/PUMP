import { ensureDb, query } from "../src/lib/db";

async function main() {
  await ensureDb();
  const insured = await query<{ n: number }>("select count(*)::int as n from insured_persons");
  const attached = await query<{ n: number }>(
    "select count(*)::int as n from attachments where source = 'showcase'",
  );
  const users = await query<{ login: string }>("select login from users order by login");
  console.log(JSON.stringify({ insured: insured[0].n, attached: attached[0].n, users }));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
