/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de administración TIC.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
// MAPA TIC: catálogo y consola de bases de datos. Mantén separadas las operaciones
// de lectura y escritura, valida siempre la base elegida y evita SQL sin límites.
import { NextRequest, NextResponse } from 'next/server';
import { env } from 'cloudflare:workers';
import { getSessionUser } from '@/lib/auth';
import { isPermissionsAdmin } from '@/lib/module-permissions';

const DATABASES = {
  gestion: { label: 'gestion-unificada-db', binding: 'DB' },
  packing: { label: 'paddy-packing-list-db', binding: 'PACKING_DB' },
} as const;

function selectDatabase(key: string | null) {
  const selected = key === 'packing' ? 'packing' : 'gestion';
  const packingDb = (env as unknown as { PACKING_DB?: D1Database }).PACKING_DB;
  return {
    key: selected,
    info: DATABASES[selected],
    database: selected === 'packing' ? packingDb : env.DB,
  };
}

/** Consulta y devuelve datos de administración TIC tras validar la solicitud y los permisos. */
export async function GET(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!isPermissionsAdmin(user?.email))
    return NextResponse.json(
      { error: 'Solo Administración puede consultar esta base de datos.' },
      { status: user ? 403 : 401 },
    );
  const current = selectDatabase(request.nextUrl.searchParams.get('database'));
  const database = current.database;
  if (!database)
    return NextResponse.json(
      { error: 'La base de datos D1 no está disponible.' },
      { status: 503 },
    );
  const selected = request.nextUrl.searchParams.get('table');
  if (!selected) {
    const listed = await database
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name")
      .all<{ name: string }>();
    const tables = await Promise.all(
      listed.results.map(async ({ name }: { name: string }) => {
        const count = await database
          .prepare(`SELECT COUNT(*) AS count FROM "${name.replaceAll('"', '""')}"`)
          .first<{ count: number }>();
        return { name, label: name, count: Number(count?.count || 0) };
      }),
    );
    return NextResponse.json({
      database: current.info.label,
      databaseKey: current.key,
      databases: Object.entries(DATABASES).map(([key, value]) => ({ key, label: value.label })),
      source: 'Cloudflare D1 · producción',
      tables,
    });
  }
  const exists = await database
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")
    .bind(selected)
    .first<{ name: string }>();
  if (!exists)
    return NextResponse.json({ error: 'Tabla no permitida.' }, { status: 400 });
  const table = { name: selected, label: selected };
  const safeTable = `"${selected.replaceAll('"', '""')}"`;
  const page = Math.max(
    1,
    Number(request.nextUrl.searchParams.get('page')) || 1,
  );
  const limit = 100;
  const offset = (page - 1) * limit;
  const [count, columns, rows] = await Promise.all([
    database
      .prepare(`SELECT COUNT(*) AS count FROM ${safeTable}`)
      .first<{ count: number }>(),
    database
      .prepare(`PRAGMA table_info(${safeTable})`)
      .all<{ name: string; type: string; notnull: number; pk: number }>(),
    database
      .prepare(`SELECT * FROM ${safeTable} ORDER BY rowid LIMIT ? OFFSET ?`)
      .bind(limit, offset)
      .all<Record<string, unknown>>(),
  ]);
  const total = Number(count?.count || 0);
  return NextResponse.json({
    table,
    columns: columns.results,
    rows: rows.results,
    page,
    limit,
    total,
    pages: Math.max(1, Math.ceil(total / limit)),
  });
}

const FORBIDDEN_SQL =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|ANALYZE)\b/i;

/** Crea o ejecuta datos de administración TIC tras validar la solicitud y los permisos. */
export async function POST(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!isPermissionsAdmin(user?.email))
    return NextResponse.json(
      { error: 'Solo Administración puede ejecutar consultas SQL.' },
      { status: user ? 403 : 401 },
    );
  const body = (await request.json().catch(() => ({}))) as {
    sql?: unknown;
    database?: unknown;
  };
  const current = selectDatabase(typeof body.database === 'string' ? body.database : null);
  const database = current.database;
  if (!database)
    return NextResponse.json(
      { error: 'La base de datos D1 no está disponible.' },
      { status: 503 },
    );

  let sql = typeof body.sql === 'string' ? body.sql.trim() : '';
  if (sql.endsWith(';')) sql = sql.slice(0, -1).trim();
  if (!sql || sql.length > 10_000)
    return NextResponse.json(
      { error: 'Escribe una consulta SQL de hasta 10.000 caracteres.' },
      { status: 400 },
    );
  if (
    !/^(SELECT|WITH)\b/i.test(sql) ||
    FORBIDDEN_SQL.test(sql) ||
    sql.includes(';') ||
    /(--|\/\*)/.test(sql)
  )
    return NextResponse.json(
      { error: 'Solo se permiten consultas de lectura SELECT o WITH, en una única sentencia.' },
      { status: 400 },
    );

  try {
    const started = Date.now();
    const result = await database.prepare(`SELECT * FROM (${sql}) LIMIT 500`).all();
    const rows = result.results as Record<string, unknown>[];
    return NextResponse.json({
      rows,
      columns: rows.length ? Object.keys(rows[0]) : [],
      count: rows.length,
      truncated: rows.length === 500,
      durationMs: Date.now() - started,
      database: current.info.label,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'La consulta SQL no es válida.' },
      { status: 400 },
    );
  }
}
