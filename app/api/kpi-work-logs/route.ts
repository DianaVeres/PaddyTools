/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de api / kpi work logs.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq, gte, lte } from 'drizzle-orm';
import { getDb } from '@/db';
import { kpiWorkLogs } from '@/db/schema';
import { getSessionUser } from '@/lib/auth';
import { sessionActor } from '@/lib/session-operator';
import { canDeleteIncidents, canManageMaintenance } from '@/lib/permissions';
import { validateKpiWorkLog } from '@/lib/kpi-work-log';

/** Consulta y devuelve datos de api / kpi work logs tras validar la solicitud y los permisos. */
export async function GET(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user)
    return NextResponse.json(
      { error: 'Debes iniciar sesión.' },
      { status: 401 },
    );
  const from = request.nextUrl.searchParams.get('from')?.slice(0, 10) || '';
  const to = request.nextUrl.searchParams.get('to')?.slice(0, 10) || '';
  const rows = await getDb()
    .select()
    .from(kpiWorkLogs)
    .where(and(
      from ? gte(kpiWorkLogs.workDate, from) : undefined,
      to ? lte(kpiWorkLogs.workDate, to) : undefined,
    ))
    .orderBy(desc(kpiWorkLogs.workDate), desc(kpiWorkLogs.createdAt));
  return NextResponse.json({ logs: rows });
}

/** Crea o ejecuta datos de api / kpi work logs tras validar la solicitud y los permisos. */
export async function POST(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user)
    return NextResponse.json(
      { error: 'Debes iniciar sesión.' },
      { status: 401 },
    );
  try {
    const data = validateKpiWorkLog(
      (await request.json()) as Record<string, unknown>,
    );
    if (data.activity === 'mantenimiento' && !canManageMaintenance(user))
      return NextResponse.json(
        { error: 'Solo Administración puede registrar Mantenimiento.' },
        { status: 403 },
      );
    const log = {
      id: `KPI-${crypto.randomUUID()}`,
      ...data,
      workerEmail: sessionActor(user).email,
      workerName: sessionActor(user).displayName,
      createdAt: new Date(),
    };
    await getDb().insert(kpiWorkLogs).values(log);
    return NextResponse.json({ log }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'No se pudo guardar el registro de trabajo.',
      },
      { status: 400 },
    );
  }
}

/** Elimina o desactiva datos de api / kpi work logs tras validar la solicitud y los permisos. */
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
  if (!id)
    return NextResponse.json(
      { error: 'Falta identificar el registro.' },
      { status: 400 },
    );
  const [existing] = await getDb()
    .select()
    .from(kpiWorkLogs)
    .where(eq(kpiWorkLogs.id, id))
    .limit(1);
  if (!existing)
    return NextResponse.json(
      { error: 'No se encontró el registro.' },
      { status: 404 },
    );
  if (existing.workerEmail !== sessionActor(user).email && !canDeleteIncidents(user))
    return NextResponse.json(
      { error: 'No tienes permiso para eliminar el registro de otra persona.' },
      { status: 403 },
    );
  await getDb()
    .delete(kpiWorkLogs)
    .where(and(eq(kpiWorkLogs.id, id)));
  return NextResponse.json({ deleted: true });
}
