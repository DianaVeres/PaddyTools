import { incidentRecords } from '@/db/schema';
import { NextResponse } from 'next/server';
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
    return NextResponse.json({ rows: await listIncidents('shipments') });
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
  if (body.destination !== 'school' && body.destination !== 'other')
    return NextResponse.json({ error: 'Indica si el envío va al colegio o a otro destino.' }, { status: 400 });
  const items = validatedShipmentItems(body.items);
  if (!items) return NextResponse.json({ error: 'Revisa las prendas y unidades del envío.' }, { status: 400 });
  try {
    const change = await incidentStatusUpdate({ id: body.id, sent: true }, user, {
      requirePendingShipment: true, shipmentItems: items, shipmentDestination: body.destination,
    });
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
