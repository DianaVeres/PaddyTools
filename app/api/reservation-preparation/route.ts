/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de reservas.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { markMondayReservationPrepared, mondayReservationDelivery } from '@/lib/monday-reservation-delivery';
import { prepareCatalogBarcode } from '@/lib/preparation-barcode';
import { env } from 'cloudflare:workers';
import { NextResponse } from 'next/server';
import { isStorePickupUndoInProgress, listPendingStorePickups, queueStorePickup } from '@/lib/store-pickup-queue';
import { recordPreparedDispatch } from '@/lib/prepared-dispatch-history';
import { sessionActor } from '@/lib/session-operator';
import { getSessionUser } from '@/lib/auth';
import { lookupMondayRecords } from '@/lib/monday-lookup';
import { canPrepareReservation, isDeliveredReservation, isStorePickupReservation, reservationPendingUnits, reservationReference } from '@/lib/reservation-preparation';

/** Consulta y devuelve datos de reservas tras validar la solicitud y los permisos. */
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

/** Crea o ejecuta datos de reservas tras validar la solicitud y los permisos. */
export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user?.permissions.includes('reservas'))
    return NextResponse.json({ error: 'Sin permiso para preparar reservas.' }, { status: user ? 403 : 401 });

  const token = (env as unknown as Record<string, string>).MONDAY_API_TOKEN;
  if (!token) return NextResponse.json({ error: 'Monday no está configurado.' }, { status: 503 });
  try {
    const body = await request.json() as { reference?: string; ids?: unknown; quantities?: Record<string, number> };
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
      const quantity = reservationPendingUnits(row);
      if (!Number.isSafeInteger(quantity) || quantity <= 0 ||
        (body.quantities && body.quantities[id] !== quantity) || !canPrepareReservation(row)) { failedIds.push(id); continue; }
      try {
        const store = isStorePickupReservation(row.observations);
        const history = recordPreparedDispatch({
          id: 'reserva:' + id, kind: 'reserva', reference, customer: row.customer, units: quantity,
          pickupId: store ? 'reserva:' + id : undefined,
          preparedBy: sessionActor(user).displayName, treatment: store ? 'dispatch-store' : 'dispatch-sent',
        });
        if (store) {
          if (row.podDelivered.trim().toUpperCase() === 'OK') { failedIds.push(id); continue; }
          const pickup = await env.DB.prepare('SELECT source, collected_at FROM store_pickup_queue WHERE id = ?')
            .bind('reserva:' + id).first<{ source: string; collected_at: number | null }>();
          if (pickup?.collected_at || (pickup && isStorePickupUndoInProgress(pickup.source))) { failedIds.push(id); continue; }
          if (pickup?.source === 'preparation') { queuedIds.push(id); continue; }
          await markMondayReservationPrepared(row, token);
          await env.DB.batch([queueStorePickup({ id: 'reserva:' + id, kind: 'reserva', reference, customer: row.customer,
            details: [row.articleDescription || row.article || row.code, row.size, quantity + ' uds.'].filter(Boolean).join(' · ') }), history]);
          queuedIds.push(id);
          continue;
        }
        delivery ??= await mondayReservationDelivery(token);
        await delivery.deliver(row);
        await history.run();
        updatedIds.push(id);
      } catch {
        failedIds.push(id);
      }
    }
    return NextResponse.json({ updatedIds, queuedIds, failedIds, status: delivery?.label || 'Reserva Entregada / Enviada' });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'No se pudo preparar la reserva.' }, { status: 502 });
  }
}
