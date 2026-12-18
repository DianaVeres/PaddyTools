/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de api / incident preparation.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { env } from 'cloudflare:workers';
import { recordPreparedDispatch } from '@/lib/prepared-dispatch-history';
import { sessionActor } from '@/lib/session-operator';
import { incidentRecords } from '@/db/schema';
import { NextResponse } from 'next/server';
import { hasPendingStorePickup, queueStorePickup } from '@/lib/store-pickup-queue';
import { getSessionUser } from '@/lib/auth';
import { incidentStatusUpdate } from '@/lib/incident-actions';
import { validatedShipmentItems } from '@/lib/incident-preparation';
import { listIncidents } from '@/lib/incident-query';
import { prepareCatalogBarcode } from '@/lib/preparation-barcode';

/** Consulta y devuelve datos de api / incident preparation tras validar la solicitud y los permisos. */
export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user?.permissions.includes('incidencias'))
    return NextResponse.json({ error: 'Sin permiso para preparar incidencias.' }, { status: user ? 403 : 401 });
  try {
    const params = new URL(request.url).searchParams;
    if (params.has('barcode')) return await prepareCatalogBarcode(params.get('barcode'));
    return NextResponse.json({ rows: await listIncidents('shipments') });
  } catch {
    return NextResponse.json({ error: 'No se pudieron cargar las incidencias o el catálogo.' }, { status: 502 });
  }
}

/** Crea o ejecuta datos de api / incident preparation tras validar la solicitud y los permisos. */
export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user?.permissions.includes('incidencias'))
    return NextResponse.json({ error: 'Sin permiso para preparar incidencias.' }, { status: user ? 403 : 401 });

  const body = await request.json().catch(() => null) as { id?: unknown; items?: unknown; destination?: unknown } | null;
  if (typeof body?.id !== 'string' || !body.id.trim())
    return NextResponse.json({ error: 'Selecciona la incidencia que vas a enviar.' }, { status: 400 });
  if (body.destination !== 'school' && body.destination !== 'other' && body.destination !== 'store')
    return NextResponse.json({ error: 'Indica si el envío va al colegio o a otro destino.' }, { status: 400 });
  const items = validatedShipmentItems(body.items);
  if (!items) return NextResponse.json({ error: 'Revisa las prendas y unidades del envío.' }, { status: 400 });
  try {
    if (await hasPendingStorePickup('incidencia:' + body.id))
      return NextResponse.json({ error: 'Esta incidencia ya está en Recogidas en tienda.' }, { status: 409 });
    const change = await incidentStatusUpdate({ id: body.id, sent: true }, user, {
      requirePendingShipment: true, shipmentItems: items, shipmentDestination: body.destination === 'store' ? undefined : body.destination,
    });
    const history = change && recordPreparedDispatch({
      id: 'incidencia:' + body.id + ':' + change.incident.updatedAt, kind: 'incidencia',
      reference: change.incident.orderNumber, customer: change.incident.customerName,
      units: items.reduce((total, item) => total + item.quantity, 0), preparedBy: sessionActor(user).displayName,
      pickupId: body.destination === 'store' ? 'incidencia:' + body.id : undefined,
      treatment: body.destination === 'store' ? 'dispatch-store' : 'dispatch-sent',
    });
    if (change && history && body.destination === 'store') {
      await env.DB.batch([queueStorePickup({ id: 'incidencia:' + body.id, kind: 'incidencia', reference: change.incident.orderNumber,
        customer: change.incident.customerName, details: items.map((item) => `${item.name} · Talla ${item.size || '—'} · ${item.quantity} uds.`).join('\n') }), history]);
      return NextResponse.json({ queued: true });
    }
    const school = change?.incident.shipmentSchool || change?.incident.school;
    if (change && body.destination === 'school' && !school)
      return NextResponse.json({ error: 'Indica el colegio de envío en la incidencia.' }, { status: 400 });
    const updated = change ? await change.statement.returning({ id: incidentRecords.id }) : [];
    if (!change || !updated.length)
      return NextResponse.json({ error: 'La incidencia ya no está pendiente de envío. Actualiza el listado.' }, { status: 409 });
    await history?.run();
    return NextResponse.json({ incident: change.incident });
  } catch {
    return NextResponse.json({ error: 'No se pudo confirmar el envío.' }, { status: 502 });
  }
}
