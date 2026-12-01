import { incidentRecords } from '@/db/schema';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { incidentStatusUpdate } from '@/lib/incident-actions';
import { incidentPreparationItems } from '@/lib/incident-preparation';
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

  const body = await request.json().catch(() => null) as { id?: unknown; items?: unknown } | null;
  if (typeof body?.id !== 'string' || !body.id.trim())
    return NextResponse.json({ error: 'Selecciona la incidencia que vas a enviar.' }, { status: 400 });
  const source = body.items;
  if (!Array.isArray(source) || !source.length || source.length > 100)
    return NextResponse.json({ error: 'Añade las prendas que vas a enviar.' }, { status: 400 });
  const items = incidentPreparationItems(source);
  if (items.length !== source.length || items.some((item, index) =>
    !item.name || item.name.length > 220 || item.code.length > 100 || item.size.length > 50 ||
    item.quantity !== source[index].quantity || item.quantity > 1000))
    return NextResponse.json({ error: 'Revisa las prendas y unidades del envío.' }, { status: 400 });
  try {
    const change = await incidentStatusUpdate({ id: body.id, sent: true }, user, {
      requirePendingShipment: true, shipmentItems: items,
    });
    const updated = change ? await change.statement.returning({ id: incidentRecords.id }) : [];
    if (!change || !updated.length)
      return NextResponse.json({ error: 'La incidencia ya no está pendiente de envío. Actualiza el listado.' }, { status: 409 });
    return NextResponse.json({ incident: change.incident });
  } catch {
    return NextResponse.json({ error: 'No se pudo confirmar el envío.' }, { status: 502 });
  }
}
