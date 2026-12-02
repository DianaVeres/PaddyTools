import { incidentRecords } from '@/db/schema';
import { NextResponse } from 'next/server';
import { listPendingStorePickups, queueStorePickup } from '@/lib/store-pickup-queue';
import { addSchoolPackingReference } from '@/lib/school-packing-drafts';
import { sessionActor } from '@/lib/session-operator';
import { getSessionUser } from '@/lib/auth';
import { incidentStatusUpdate } from '@/lib/incident-actions';
import { validatedShipmentItems } from '@/lib/incident-preparation';
import { listIncidents } from '@/lib/incident-query';
import { prepareCatalogBarcode } from '@/lib/preparation-barcode';

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user?.permissions.includes('incidencias'))
    return NextResponse.json({ error: 'Sin permiso para preparar incidencias.' }, { status: user ? 403 : 401 });
  try {
    const params = new URL(request.url).searchParams;
    if (params.has('barcode')) return await prepareCatalogBarcode(params.get('barcode'));
    const [rows, pickups] = await Promise.all([listIncidents('shipments'), listPendingStorePickups()]);
    const queued = new Set(pickups.map((row) => row.id));
    return NextResponse.json({ rows: rows.filter((row) => !queued.has('incidencia:' + row.id)) });
  } catch {
    return NextResponse.json({ error: 'No se pudieron cargar las incidencias o el catálogo.' }, { status: 502 });
  }
}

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
    if ((await listPendingStorePickups()).some((row) => row.id === 'incidencia:' + body.id))
      return NextResponse.json({ error: 'Esta incidencia ya está en Recogidas en tienda.' }, { status: 409 });
    const change = await incidentStatusUpdate({ id: body.id, sent: true }, user, {
      requirePendingShipment: true, shipmentItems: items, shipmentDestination: body.destination === 'store' ? undefined : body.destination,
    });
    if (change && body.destination === 'store') {
      await queueStorePickup({ id: 'incidencia:' + body.id, kind: 'incidencia', reference: change.incident.orderNumber,
        customer: change.incident.customerName, details: items.map((item) => `${item.name} · Talla ${item.size || '—'} · ${item.quantity} uds.`).join('\n') }).run();
      return NextResponse.json({ queued: true });
    }
    const school = change?.incident.shipmentSchool || change?.incident.school;
    if (change && body.destination === 'school' && !school)
      return NextResponse.json({ error: 'Indica el colegio de envío en la incidencia.' }, { status: 400 });
    const updated = change ? await change.statement.returning({ id: incidentRecords.id }) : [];
    if (!change || !updated.length)
      return NextResponse.json({ error: 'La incidencia ya no está pendiente de envío. Actualiza el listado.' }, { status: 409 });
    let draftWarning = '';
    if (body.destination === 'school' && school) {
      try {
        await addSchoolPackingReference({ sourceId: 'incidencia:' + body.id, reference: change.incident.orderNumber,
          school, actor: sessionActor(user) });
      } catch {
        draftWarning = ' No se pudo actualizar el borrador de PackingList.';
      }
    }
    return NextResponse.json({ incident: change.incident, draftWarning });
  } catch {
    return NextResponse.json({ error: 'No se pudo confirmar el envío.' }, { status: 502 });
  }
}
