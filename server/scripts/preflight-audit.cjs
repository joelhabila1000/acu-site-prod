// Pre-flight audit for the Postgres -> MySQL migration.
// READ-ONLY against Neon: only SELECTs. Produces the exact column-width list.
const path = require("path");
const root = "C:/Users/bamid/Desktop/acu-site-prod-run/joelhabila1000-acu-site-prod-773af63/acu-website/server";
const { PrismaClient } = require(path.join(root, "node_modules/@prisma/client"));
const dotenv = require(path.join(root, "node_modules/dotenv"));
process.chdir(root);
dotenv.config();
const p = new PrismaClient();

const q = (sql) => p.$queryRawUnsafe(sql);

(async () => {
  try {
    console.log("=== 1. SIZE / QUOTA ===");
    const size = await q("SELECT pg_size_pretty(pg_database_size(current_database())) AS pretty, pg_database_size(current_database()) AS bytes");
    console.log(`database size: ${size[0].pretty} (${size[0].bytes} bytes)`);
    console.log(`neon free storage cap: 1 GB -> used ${((Number(size[0].bytes) / 1073741824) * 100).toFixed(2)}%`);

    console.log("\n=== 2. ALL TABLES + ROW COUNTS ===");
    const tables = await q(`
      SELECT c.relname AS name,
             (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS cols
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' ORDER BY c.relname`);
    let totalRows = 0;
    const counts = {};
    for (const t of tables) {
      const r = await q(`SELECT count(*)::int AS n FROM "${t.name}"`);
      counts[t.name] = r[0].n;
      totalRows += r[0].n;
      console.log(`${t.name.padEnd(24)} cols=${String(t.cols).padStart(2)}  rows=${r[0].n}`);
    }
    console.log(`TOTAL rows: ${totalRows}`);

    console.log("\n=== 3. TEXT / STRING COLUMNS: MAX CHAR LENGTH (exact LongText decision) ===");
    const textCols = await q(`
      SELECT c.table_name AS t, c.column_name AS col, c.data_type AS dtype,
             c.character_maximum_length AS maxlen
      FROM information_schema.columns c
      WHERE c.table_schema='public' AND c.data_type IN ('text','character varying','character')
      ORDER BY c.table_name, c.column_name`);
    for (const c of textCols) {
      try {
        const r = await q(`SELECT max(length("${c.col}"))::int AS m FROM "${c.t}"`);
        const max = r[0].m || 0;
        let verdict = "ok (VARCHAR 191)";
        if (max > 191) verdict = "*** needs VarChar(512)+ ***";
        if (max > 4000) verdict = "*** needs LongText ***";
        if (max > 60000) verdict = "!!! EXCEEDS MySQL TEXT 64KB !!!";
        if (max > 0) console.log(`${c.t}.${c.col}: ${c.dtype} max=${max}  ${verdict}`);
      } catch (e) {
        console.log(`${c.t}.${c.col}: ERR ${e.message.slice(0, 50)}`);
      }
    }

    console.log("\n=== 4. CASE-INSENSITIVE UNIQUE COLLISIONS (blocks MySQL import) ===");
    const uniques = await q(`
      SELECT tc.table_name AS t, kcu.column_name AS col
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
      WHERE tc.table_schema='public' AND tc.constraint_type='UNIQUE'`);
    let collisions = 0;
    for (const u of uniques) {
      try {
        const r = await q(`SELECT lower("${u.col}") AS k, count(*)::int AS n FROM "${u.t}" WHERE "${u.col}" IS NOT NULL GROUP BY 1 HAVING count(*) > 1`);
        if (r.length) {
          collisions += r.length;
          console.log(`COLLISION ${u.t}.${u.col}: ${JSON.stringify(r)}`);
        }
      } catch { /* a table without that unique constraint shape */ }
    }
    console.log(collisions === 0 ? "no case-insensitive collisions found" : `${collisions} collision group(s) MUST be resolved before import`);

    console.log("\n=== 5. JSON COLUMNS VALIDITY ===");
    const jsonCols = await q(`
      SELECT table_name AS t, column_name AS col FROM information_schema.columns
      WHERE table_schema='public' AND data_type='jsonb' ORDER BY table_name`);
    for (const j of jsonCols) {
      const r = await q(`SELECT count(*)::int AS n FROM "${j.t}" WHERE "${j.col}" IS NOT NULL`);
      console.log(`${j.t}.${j.col}: ${r[0].n} non-null values (jsonb is always valid)`);
    }

    console.log("\n=== 6. ORPHAN FK CHECK (dump order safety) ===");
    const fks = await q(`
      SELECT tc.table_name AS child, kcu.column_name AS col,
             ccu.table_name AS parent, ccu.column_name AS pcol
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name=kcu.constraint_name AND tc.table_schema=kcu.table_schema
      JOIN information_schema.constraint_column_usage ccu
        ON ccu.constraint_name=tc.constraint_name AND ccu.table_schema=tc.table_schema
      WHERE tc.table_schema='public' AND tc.constraint_type='FOREIGN KEY'`);
    let orphans = 0;
    for (const f of fks) {
      const r = await q(`SELECT count(*)::int AS n FROM "${f.child}" c WHERE c."${f.col}" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "${f.parent}" p WHERE p."${f.pcol}" = c."${f.col}")`);
      if (r[0].n > 0) { orphans += r[0].n; console.log(`ORPHANS ${f.child}.${f.col} -> ${f.parent}: ${r[0].n}`); }
    }
    console.log(orphans === 0 ? `all ${fks.length} foreign keys are intact` : `${orphans} orphan row(s) detected`);
  } catch (e) {
    console.log("FATAL:", e.message);
  }
  await p.$disconnect();
})();
