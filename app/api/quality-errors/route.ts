/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de errores de calidad.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { authUsers, kpiWorkLogs, qualityErrors } from '@/db/schema';
import { getSessionUser } from '@/lib/auth';
import { sessionActor } from '@/lib/session-operator';
import { canDeleteIncidents } from '@/lib/permissions';
import {
  calculateQualitySnapshot,
  validateQualityError,
} from '@/lib/quality-error';

const date = (value: string | null) => value?.slice(0, 10) || '';
const sameWorker = (value: string, worker: string) =>
  value.trim().toLowerCase() === worker;

/** Consulta y devuelve datos de errores de calidad tras validar la solicitud y los permisos. */
export async function GET(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user)
    return NextResponse.json(
      { error: 'Debes iniciar sesión.' },
      { status: 401 },
    );
  const from = date(request.nextUrl.searchParams.get('from'));
  const to = date(request.nextUrl.searchParams.get('to'));
  const worker =
    request.nextUrl.searchParams.get('worker')?.trim().toLowerCase() || '';
  if (from && to && from > to)
    return NextResponse.json(
      { error: 'La fecha inicial no puede ser posterior a la final.' },
      { status: 400 },
    );
  const [datedErrors, datedWorkLogs, users] = await Promise.all([
    getDb()
      .select()
      .from(qualityErrors)
      .where(and(
        from ? gte(qualityErrors.errorDate, from) : undefined,
        to ? lte(qualityErrors.errorDate, to) : undefined,
      ))
      .orderBy(desc(qualityErrors.errorDate), desc(qualityErrors.createdAt)),
    getDb().select({
      workerEmail: kpiWorkLogs.workerEmail,
      workerName: kpiWorkLogs.workerName,
      activity: kpiWorkLogs.activity,
      orders: kpiWorkLogs.orders,
      products: kpiWorkLogs.products,
      packingLists: kpiWorkLogs.packingLists,
    }).from(kpiWorkLogs)
      .where(and(
        from ? gte(kpiWorkLogs.workDate, from) : undefined,
        to ? lte(kpiWorkLogs.workDate, to) : undefined,
      ))
      .orderBy(sql`${kpiWorkLogs}.rowid`),
    getDb()
      .select({ email: authUsers.email, displayName: authUsers.displayName })
      .from(authUsers)
      .where(eq(authUsers.active, true)),
  ]);
  const errors = worker
    ? datedErrors.filter((row) => sameWorker(row.responsibleEmail, worker))
    : datedErrors;
  const workLogs = worker
    ? datedWorkLogs.filter((row) => sameWorker(row.workerEmail, worker))
    : datedWorkLogs;
  return NextResponse.json(
    {
      errors,
      workers: users.sort((a, b) =>
        a.displayName.localeCompare(b.displayName, 'es'),
      ),
      metrics: calculateQualitySnapshot(errors, workLogs),
    },
    { headers: { 'cache-control': 'no-store' } },
  );
}

/** Crea o ejecuta datos de errores de calidad tras validar la solicitud y los permisos. */
export async function POST(request: NextRequest) {
  const reporter = await getSessionUser(request);
  if (!reporter)
    return NextResponse.json(
      { error: 'Debes iniciar sesión.' },
      { status: 401 },
    );
  try {
    const input = validateQualityError(
      (await request.json()) as Record<string, unknown>,
    );
    const [responsible] = await getDb()
      .select({ email: authUsers.email, displayName: authUsers.displayName })
      .from(authUsers)
      .where(
        and(
          eq(authUsers.email, input.responsibleEmail),
          eq(authUsers.active, true),
        ),
      )
      .limit(1);
    if (!responsible)
      return NextResponse.json(
        { error: 'La persona seleccionada no es un usuario activo.' },
        { status: 400 },
      );
    const now = new Date();
    const row = {
      id: `ERR-${crypto.randomUUID()}`,
      ...input,
      responsibleEmail: responsible.email,
      responsibleName: responsible.displayName,
      reporterEmail: sessionActor(reporter).email,
      reporterName: sessionActor(reporter).displayName,
      createdAt: now,
      updatedAt: now,
    };
    await getDb().insert(qualityErrors).values(row);
    return NextResponse.json({ errorRecord: row }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'No se pudo registrar el error.',
      },
      { status: 400 },
    );
  }
}

/** Actualiza parcialmente datos de errores de calidad tras validar la solicitud y los permisos. */
export async function PATCH(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user)
    return NextResponse.json(
      { error: 'Debes iniciar sesión.' },
      { status: 401 },
    );
  const body = (await request.json()) as { id?: string; resolved?: boolean };
  const id = String(body.id || '').trim();
  if (!id)
    return NextResponse.json(
      { error: 'Falta identificar el error.' },
      { status: 400 },
    );
  await getDb()
    .update(qualityErrors)
    .set({ resolved: Boolean(body.resolved), updatedAt: new Date() })
    .where(eq(qualityErrors.id, id));
  return NextResponse.json({ updated: true });
}

/** Elimina o desactiva datos de errores de calidad tras validar la solicitud y los permisos. */
export async function DELETE(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user)
    return NextResponse.json(
      { error: 'Debes iniciar sesión.' },
      { status: 401 },
    );
  const id = String(
    ((await request.json()) as { id?: string }).id || '',
  ).trim();
  const [existing] = await getDb()
    .select()
    .from(qualityErrors)
    .where(eq(qualityErrors.id, id))
    .limit(1);
  if (!existing)
    return NextResponse.json(
      { error: 'No se encontró el error.' },
      { status: 404 },
    );
  if (existing.reporterEmail !== sessionActor(user).email && !canDeleteIncidents(user))
    return NextResponse.json(
      { error: 'No tienes permiso para eliminar este registro.' },
      { status: 403 },
    );
  await getDb().delete(qualityErrors).where(eq(qualityErrors.id, id));
  return NextResponse.json({ deleted: true });
}
