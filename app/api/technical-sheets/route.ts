/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de fichas técnicas.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextRequest, NextResponse } from 'next/server';
import { asc, eq, gt, like, or, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import {
  stmTechnicalSheetColors,
  stmTechnicalSheetSections,
  stmTechnicalSheets,
} from '@/db/schema';
import { getSessionUser } from '@/lib/auth';
import { env } from 'cloudflare:workers';

const searchLimit = 100;

/** Consulta y devuelve datos de fichas técnicas tras validar la solicitud y los permisos. */
export async function GET(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user)
    return NextResponse.json({ error: 'Debes iniciar sesión.' }, { status: 401 });
  if (!user.permissions.includes('fichas'))
    return NextResponse.json({ error: 'No tienes acceso a Fichas técnicas.' }, { status: 403 });

  const photo = request.nextUrl.searchParams.get('photo');
  if (photo !== null) {
    const season = request.nextUrl.searchParams.get('season') ?? '';
    const extension = photo.match(/^[^/\\]+\.(jpe?g|png|webp)$/i)?.[1].toLowerCase();
    if (!extension || !/^\d+$/.test(season)) return new Response(null, { status: 404 });
    const { results } = await env.DB.prepare(
      'SELECT data FROM stm_photos WHERE photo_key = ? ORDER BY part',
    ).bind(`${season}/${photo}`).all<{ data: string }>();
    if (!results.length) return new Response(null, { status: 404 });
    const bytes = Uint8Array.from(atob(results.map(({ data }) => data).join('')), (char) => char.charCodeAt(0));
    return new Response(bytes, { headers: {
      'Content-Type': `image/${extension.startsWith('jp') ? 'jpeg' : extension}`,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    } });
  }

  const db = getDb();
  const after = request.nextUrl.searchParams.get('exportAfter');
  if (after !== null) {
    const batch = await db.select({ id: stmTechnicalSheets.id })
      .from(stmTechnicalSheets)
      .where(after ? gt(stmTechnicalSheets.id, after) : undefined)
      .orderBy(asc(stmTechnicalSheets.id))
      .limit(101);
    const ids = batch.slice(0, 100).map(({ id }) => id);
    return NextResponse.json({ ids, next: batch.length > 100 ? ids.at(-1) : null });
  }

  const id = request.nextUrl.searchParams.get('id');
  const code = request.nextUrl.searchParams.get('code')?.trim();
  if (id || code) {
    const sheetId = id || db
      .select({ id: stmTechnicalSheets.id })
      .from(stmTechnicalSheets)
      .where(eq(stmTechnicalSheets.code, code ?? ''))
      .orderBy(sql`rowid`)
      .limit(1);
    const [[sheet], colors, sections] = await db.batch([
      db.select()
        .from(stmTechnicalSheets)
        .where(eq(stmTechnicalSheets.id, sheetId)),
      db.select()
        .from(stmTechnicalSheetColors)
        .where(eq(stmTechnicalSheetColors.technicalSheetId, sheetId))
        .orderBy(asc(stmTechnicalSheetColors.position)),
      db.select()
        .from(stmTechnicalSheetSections)
        .where(eq(stmTechnicalSheetSections.technicalSheetId, sheetId))
        .orderBy(
          asc(stmTechnicalSheetSections.section),
          asc(stmTechnicalSheetSections.sourceTable),
          asc(stmTechnicalSheetSections.rowIndex),
        ),
    ]);
    if (!sheet)
      return NextResponse.json({ error: 'Ficha técnica no encontrada.' }, { status: 404 });
    return NextResponse.json({ sheet: { ...sheet, colors, sections } });
  }

  const query = request.nextUrl.searchParams.get('q')?.trim() || '';
  const match = `%${query.replaceAll('%', '').replaceAll('_', '')}%`;
  const sheets = await db
    .select({
      id: stmTechnicalSheets.id,
      season: stmTechnicalSheets.season,
      code: stmTechnicalSheets.code,
      description: stmTechnicalSheets.description,
      familyDescription: stmTechnicalSheets.familyDescription,
      collectionDescription: stmTechnicalSheets.collectionDescription,
      sizes: stmTechnicalSheets.sizes,
      importedAt: stmTechnicalSheets.importedAt,
    })
    .from(stmTechnicalSheets)
    .where(
      query
        ? or(
            like(stmTechnicalSheets.code, match),
            like(stmTechnicalSheets.description, match),
            like(stmTechnicalSheets.internalDescription, match),
          )
        : undefined,
    )
    .orderBy(asc(stmTechnicalSheets.code))
    .limit(searchLimit + 1);
  return NextResponse.json({
    sheets: sheets.slice(0, searchLimit),
    truncated: sheets.length > searchLimit,
  });
}
