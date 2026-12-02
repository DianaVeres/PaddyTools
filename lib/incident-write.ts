import { env } from 'cloudflare:workers';
import { queueStorePickup } from '@/lib/store-pickup-queue';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { incidentRecords } from '@/db/schema';
import {
  incidentFieldsFor,
  incidentTextValue,
  mapStoredIncident,
  nextAutomaticIncidentId,
  readAllIncidentRows,
} from '@/lib/incident-store';
import {
  incidentResolutionFromRecord,
  resolvedIncidentState,
} from '@/lib/incident-resolution';
import type { AuthUser } from '@/lib/auth';
import { validatedShipmentItems } from '@/lib/incident-preparation';
import { appendIncidentAudit } from '@/lib/incident-audit';

export class IncidentValidationError extends Error {}
export class IncidentPermissionError extends Error {}

export async function allocateAutomaticIncidentId() {
  return nextAutomaticIncidentId(await readAllIncidentRows());
}

export async function prepareIncidentWrite(
  incoming: Record<string, unknown>,
  options: { allowManual?: boolean; actor?: AuthUser | null; creationId?: string } = {},
) {
  const rows = await readAllIncidentRows();
  let originalReference = incidentTextValue(incoming.order_number)
    .trim()
    .toUpperCase();
  if (!originalReference && Boolean(incoming.auto_generate_id))
    originalReference = await nextAutomaticIncidentId(rows);
  if (!originalReference)
    throw new IncidentValidationError('Falta el número de pedido.');

  const record: Record<string, unknown> = {
    ...incoming,
    order_number: /^I/.test(originalReference)
      ? originalReference
      : `I${originalReference}`,
  };
  if (!incidentTextValue(record.incident_school_name).trim())
    throw new IncidentValidationError(
      'Selecciona el colegio de la incidencia.',
    );
  if (!incidentTextValue(record.incident_text).trim())
    throw new IncidentValidationError(
      'Describe la incidencia antes de guardar.',
    );

  if (incoming.shipment_items !== undefined && Boolean(Number(record.shipping_required))) {
    const shipmentItems = validatedShipmentItems(incoming.shipment_items);
    if (!shipmentItems) throw new IncidentValidationError('Indica las prendas que hay que enviar y sus unidades.');
    record.shipment_items = shipmentItems;
  }

  const requestedId = incidentTextValue(incoming.record_id).trim();
  const previous = requestedId
    ? rows.find((row) => row.id === requestedId)
    : undefined;
  const now = new Date().toISOString();
  const saved: Record<string, unknown> = {
    ...previous?.data,
    ...record,
    source_type:
      incidentTextValue(record.source_type) ||
      incidentTextValue(previous?.data.source_type) ||
      'order',
    products_json:
      typeof record.products_json === 'string'
        ? record.products_json
        : JSON.stringify(record.products_json || []),
    created_at: incidentTextValue(previous?.data.created_at) || now,
    updated_at: now,
    recurrence_count:
      Number(previous?.data.recurrence_count || 0) +
      (Boolean(record.is_recurrence) ? 1 : 0),
    audit_log_json: appendIncidentAudit(
      previous?.data.audit_log_json,
      previous ? 'Incidencia modificada' : 'Incidencia creada',
      options.actor || null,
      now,
    ),
  };
  if (
    incidentTextValue(saved.source_type).toLowerCase() === 'manual' &&
    !options.allowManual
  )
    throw new IncidentPermissionError(
      'Solo Rocío o Administración pueden crear Incidencias nuestras.',
    );
  if (Number(saved.store_pickup) && Number(saved.shipping_required))
    throw new IncidentValidationError('Elige recogida en tienda o envío para la incidencia.');
  const solved = resolvedIncidentState(
    incidentResolutionFromRecord(saved),
    Boolean(Number(saved.solved)),
  );
  saved.solved = solved ? 1 : 0;
  saved.solved_at = solved
    ? incidentTextValue(previous?.data.solved_at) || now
    : '';
  const statusChanges = [
    {
      field: 'pickup_received',
      enabled: 'Recogida marcada como recibida',
      disabled: 'Recogida devuelta a pendiente',
    },
    {
      field: 'sent',
      enabled: 'Envío marcado como enviado',
      disabled: 'Envío devuelto a pendiente',
    },
    {
      field: 'solved',
      enabled: 'Incidencia marcada como solucionada',
      disabled: 'Incidencia reabierta',
    },
  ] as const;
  for (const change of statusChanges) {
    const before = Boolean(Number(previous?.data[change.field]));
    const after = Boolean(Number(saved[change.field]));
    if (before === after) continue;
    saved.audit_log_json = appendIncidentAudit(
      saved.audit_log_json,
      after ? change.enabled : change.disabled,
      options.actor || null,
      now,
    );
  }
  const id = previous?.id || options.creationId || `INC-${crypto.randomUUID()}`;
  const db = getDb();
  const fields = incidentFieldsFor(id, saved);
  const insert = db.insert(incidentRecords).values(fields);
  const statement = previous
    ? db.update(incidentRecords).set(fields).where(eq(incidentRecords.id, id))
    : options.creationId ? insert.onConflictDoNothing({ target: incidentRecords.id }) : insert;
  return {
    statement,
    result: {
      ok: true,
      id,
      row: { ...saved, record_id: id },
      incident: mapStoredIncident({ id, data: saved }),
    },
  };
}

export async function saveIncident(
  incoming: Record<string, unknown>,
  options: { allowManual?: boolean; actor?: AuthUser | null } = {},
) {
  const { statement, result } = await prepareIncidentWrite(incoming, options);
  const incident = result.incident;
  const pickupId = 'incidencia:' + incident.id;
  const queueChange = incident.storePickup && !incident.sent
    ? queueStorePickup({
        id: pickupId, kind: 'incidencia', reference: incident.orderNumber,
        customer: incident.customerName, details: incident.incidentText, source: 'incident-form',
      })
    : env.DB.prepare("DELETE FROM store_pickup_queue WHERE id = ? AND source = 'incident-form' AND collected_at IS NULL")
        .bind(pickupId);
  const write = statement.toSQL();
  await env.DB.batch([env.DB.prepare(write.sql).bind(...write.params), queueChange]);
  return result;
}
