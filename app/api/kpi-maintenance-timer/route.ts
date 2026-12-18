/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de api / kpi maintenance timer.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextResponse } from 'next/server';
import { getSessionUser, sessionTokenHash, sha256 } from '@/lib/auth';
import { finishMaintenanceTimer, getMaintenanceTimer, startMaintenanceTimer } from '@/lib/kpi-maintenance-timer';
import { canManageMaintenance } from '@/lib/permissions';

const noCache = { headers: { 'Cache-Control': 'private, no-store' } };

/** Consulta y devuelve datos de api / kpi maintenance timer tras validar la solicitud y los permisos. */
export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return NextResponse.json({ error: 'Debes iniciar sesión.' }, { status: 401 });
  if (!canManageMaintenance(user))
    return NextResponse.json({ error: 'Solo Administración puede registrar Mantenimiento.' }, { status: 403 });
  return NextResponse.json({ timer: await getMaintenanceTimer(user.email) }, noCache);
}

/** Crea o ejecuta datos de api / kpi maintenance timer tras validar la solicitud y los permisos. */
export async function POST(request: Request) {
  const user = await getSessionUser(request);
  const tokenHash = await sessionTokenHash(request);
  if (!user || !tokenHash) return NextResponse.json({ error: 'Debes iniciar sesión.' }, { status: 401 });
  if (!canManageMaintenance(user))
    return NextResponse.json({ error: 'Solo Administración puede registrar Mantenimiento.' }, { status: 403 });

  const input = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (input?.action === 'finish' && typeof input.id === 'string' && input.id) {
    const timer = await finishMaintenanceTimer(user.email, tokenHash, input.id, input);
    return NextResponse.json({ timer }, noCache);
  }
  if (input?.action === 'start') {
    const legacy = typeof input.legacyStartedIso === 'string';
    const started = typeof input.legacyStartedIso === 'string' ? new Date(input.legacyStartedIso) : new Date();
    if (!Number.isFinite(started.getTime()) || started.getTime() > Date.now())
      return NextResponse.json({ error: 'La hora de inicio del contador no es válida.' }, { status: 400 });
    const id = legacy
      ? 'KPI-' + await sha256(`${user.email}:${started.toISOString()}`)
      : 'KPI-' + crypto.randomUUID();
    const timer = await startMaintenanceTimer(user.email, tokenHash, id, started);
    return NextResponse.json({ timer }, noCache);
  }
  return NextResponse.json({ error: 'La operación del contador no es válida.' }, { status: 400 });
}
