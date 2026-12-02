import { mondayReservationDelivery } from '@/lib/monday-reservation-delivery';
import { prepareCatalogBarcode } from '@/lib/preparation-barcode';
import { env } from 'cloudflare:workers';
import { NextResponse } from 'next/server';
import { addSchoolPackingReference, reservationCollege } from '@/lib/school-packing-drafts';
import { sessionActor } from '@/lib/session-operator';
import { isStorePickupReservation, listPendingStorePickups, queueStorePickup } from '@/lib/store-pickup-queue';
import { getSessionUser } from '@/lib/auth';
import { lookupMondayRecords } from '@/lib/monday-lookup';
import { canPrepareReservation, isDeliveredReservation, reservationReference } from '@/lib/reservation-preparation';

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user?.permissions.includes('reservas'))
    return NextResponse.json({ error: 'Sin permiso para preparar reservas.' }, { status: user ? 403 : 401 });
  const params = new URL(request.url).searchParams;
  if (params.get('pendingStore') === '1')
    return NextResponse.json({ ids: (await listPendingStorePickups()).filter((row) => row.kind === 'reserva')
      .map((row) => row.id.slice('reserva:'.length)) });
  return prepareCatalogBarcode(params.get('barcode'));
}

export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user?.permissions.includes('reservas'))
    return NextResponse.json({ error: 'Sin permiso para preparar reservas.' }, { status: user ? 403 : 401 });

  const token = (env as unknown as Record<string, string>).MONDAY_API_TOKEN;
  if (!token) return NextResponse.json({ error: 'Monday no está configurado.' }, { status: 503 });
  try {
    const body = await request.json() as { reference?: string; ids?: unknown };
    const reference = typeof body.reference === 'string' ? reservationReference(body.reference) : '';
    const ids = Array.isArray(body.ids) ? [...new Set(body.ids)] : [];
    if (!reference || reference.length > 80 || !ids.length || ids.length > 100 ||
      ids.some((id) => typeof id !== 'string' || !/^\d+$/.test(id)))
      return NextResponse.json({ error: 'Selecciona las prendas que vas a enviar.' }, { status: 400 });

    const records = await lookupMondayRecords(reference, token);
    const byId = new Map(records
      .filter((row) => row.kind === 'reserva' && reservationReference(row.reference) === reference)
      .map((row) => [row.id, row]));
    if (ids.some((id) => !byId.has(id)))
      return NextResponse.json({ error: 'Alguna de las prendas seleccionadas no pertenece a esta reserva.' }, { status: 409 });

    let delivery: Awaited<ReturnType<typeof mondayReservationDelivery>> | undefined;
    const updatedIds: string[] = [];
    const queuedIds: string[] = [];
    const failedIds: string[] = [];
    for (const id of ids as string[]) {
      const row = byId.get(id)!;
      if (isDeliveredReservation(row.status)) { updatedIds.push(id); continue; }
      if (!canPrepareReservation(row.status, row.pending)) { failedIds.push(id); continue; }
      try {
        if (isStorePickupReservation(row.observations)) {
          await queueStorePickup({ id: 'reserva:' + id, kind: 'reserva', reference, customer: row.customer,
            details: [row.articleDescription || row.article || row.code, row.size, (row.pending || row.units) + ' uds.'].filter(Boolean).join(' · ') }).run();
          queuedIds.push(id);
          continue;
        }
        delivery ??= await mondayReservationDelivery(token);
        await delivery.deliver(id);
        updatedIds.push(id);
      } catch {
        failedIds.push(id);
      }
    }
    const draftFailures: string[] = [];
    for (const id of updatedIds) {
      const row = byId.get(id)!;
      const school = reservationCollege(row.observations, row.school);
      if (!school) continue;
      try {
        await addSchoolPackingReference({ sourceId: 'reserva:' + id, reference, school, actor: sessionActor(user) });
      } catch { draftFailures.push(id); }
    }
    return NextResponse.json({ updatedIds, queuedIds, failedIds, draftFailures, status: delivery?.label || 'Reserva Entregada / Enviada' });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'No se pudo preparar la reserva.' }, { status: 502 });
  }
}
