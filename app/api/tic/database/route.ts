import { NextRequest, NextResponse } from 'next/server';
import { env } from 'cloudflare:workers';
import { getSessionUser } from '@/lib/auth';
import { isPermissionsAdmin } from '@/lib/module-permissions';

const TABLES = [
  { name: 'stm_technical_sheets', label: 'Fichas técnicas STM' },
  { name: 'stm_technical_sheet_colors', label: 'Colores de fichas STM' },
  { name: 'stm_technical_sheet_sections', label: 'Secciones completas STM' },
] as const;

export async function GET(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!isPermissionsAdmin(user?.email))
    return NextResponse.json(
      { error: 'Solo Administración puede consultar esta base de datos.' },
      { status: user ? 403 : 401 },
    );
  const database = env.DB;
  if (!database)
    return NextResponse.json(
      { error: 'La base de datos D1 no está disponible.' },
      { status: 503 },
    );
  const selected = request.nextUrl.searchParams.get('table');
  if (!selected) {
    const tables = await Promise.all(
      TABLES.map(async (table) => {
        const count = await database
          .prepare(`SELECT COUNT(*) AS count FROM ${table.name}`)
          .first<{ count: number }>();
        return { ...table, count: Number(count?.count || 0) };
      }),
    );
    return NextResponse.json({
      database: 'gestion-unificada-db',
      source: 'Copia STM en D1',
      tables,
    });
  }
  const table = TABLES.find((candidate) => candidate.name === selected);
  if (!table)
    return NextResponse.json({ error: 'Tabla no permitida.' }, { status: 400 });
  const page = Math.max(
    1,
    Number(request.nextUrl.searchParams.get('page')) || 1,
  );
  const limit = 100;
  const offset = (page - 1) * limit;
  const [count, columns, rows] = await Promise.all([
    database
      .prepare(`SELECT COUNT(*) AS count FROM ${table.name}`)
      .first<{ count: number }>(),
    database
      .prepare(`PRAGMA table_info(${table.name})`)
      .all<{ name: string; type: string; notnull: number; pk: number }>(),
    database
      .prepare(`SELECT * FROM ${table.name} ORDER BY rowid LIMIT ? OFFSET ?`)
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
