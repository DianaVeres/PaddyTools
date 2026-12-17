import { and, eq } from 'drizzle-orm';
import { env } from 'cloudflare:workers';
import { getDb } from '@/db';
import { incidentRecords } from '@/db/schema';
import { incidentReferenceCandidates } from '@/lib/global-search';
import {
  incidentFieldsFor,
  incidentTextValue,
  mapStoredIncident,
  readAllIncidentRows,
  type StoredIncident,
} from '@/lib/incident-store';
import {
  incidentResolutionFromRecord,
  resolvedIncidentState,
} from '@/lib/incident-resolution';
import { incidentPreparationItems, needsIncidentShipment } from '@/lib/incident-preparation';
import type { AuthUser } from '@/lib/auth';
import { appendIncidentAudit } from '@/lib/incident-audit';

export type IncidentSelector = { id?: string; orderNumber?: string };
export type IncidentStatusChanges = IncidentSelector & {
  received?: boolean;
  solved?: boolean;
  sent?: boolean;
};

export function findStoredIncident(
  rows: StoredIncident[],
  selector: IncidentSelector,
) {
  const references = incidentReferenceCandidates(
    selector.orderNumber || '',
  ).map((value) => value.toUpperCase());
  return rows.find((row) =>
    selector.id
      ? row.id === selector.id
      : references.includes(
          incidentTextValue(row.data.order_number).toUpperCase(),
        ),
  );
}

export async function incidentStatusUpdate(
  changes: IncidentStatusChanges,
  actor: AuthUser | null = null,
  options: { requirePendingShipment?: boolean; shipmentItems?: unknown[]; shipmentDestination?: 'school' | 'other' } = {},
) {
  const stored = findStoredIncident(await readAllIncidentRows(), changes);
  if (!stored || (options.requirePendingShipment && !needsIncidentShipment(mapStoredIncident(stored)))) return null;
  if (options.requirePendingShipment && Array.isArray(stored.data.shipment_items) && stored.data.shipment_items.length &&
      JSON.stringify(incidentPreparationItems(stored.data.shipment_items)) !== JSON.stringify(options.shipmentItems))
    return null;
  const now = new Date().toISOString();
  const requested = {
    ...stored.data,
    ...(options.shipmentDestination ? { shipment_destination: options.shipmentDestination } : {}),
    ...(options.shipmentItems ? { shipment_items: options.shipmentItems } : {}),
    ...(typeof changes.received === 'boolean'
      ? {
          pickup_received: changes.received ? 1 : 0,
          pickup_received_at: changes.received ? now : '',
        }
      : {}),
    ...(typeof changes.solved === 'boolean'
      ? {
          solved: changes.solved ? 1 : 0,
          solved_at: changes.solved ? now : '',
        }
      : {}),
    ...(typeof changes.sent === 'boolean'
      ? { sent: changes.sent ? 1 : 0 }
      : {}),
    updated_at: now,
  };
  const solved = resolvedIncidentState(
    incidentResolutionFromRecord(requested),
    Boolean(Number(requested.solved)),
  );
  const statusAction =
    typeof changes.received === 'boolean'
      ? changes.received
        ? 'Recogida marcada como recibida'
        : 'Recogida devuelta a pendiente'
      : typeof changes.sent === 'boolean'
        ? changes.sent
          ? 'Envío marcado como enviado'
          : 'Envío devuelto a pendiente'
        : changes.solved
          ? 'Incidencia marcada como solucionada'
          : 'Incidencia reabierta';
  let auditLog = appendIncidentAudit(
    stored.data.audit_log_json,
    statusAction,
    actor,
    now,
  );
  const wasSolved = Boolean(Number(stored.data.solved));
  if (typeof changes.solved !== 'boolean' && solved !== wasSolved)
    auditLog = appendIncidentAudit(
      auditLog,
      solved
        ? 'Incidencia solucionada automáticamente'
        : 'Incidencia reabierta automáticamente',
      actor,
      now,
    );
  const data = {
    ...requested,
    solved: solved ? 1 : 0,
    solved_at: solved ? incidentTextValue(stored.data.solved_at) || now : '',
    audit_log_json: auditLog,
  };
  return {
    statement: getDb().update(incidentRecords)
      .set(incidentFieldsFor(stored.id, data))
      .where(and(eq(incidentRecords.id, stored.id), options.requirePendingShipment && stored.data.updated_at
        ? eq(incidentRecords.updatedAt, incidentTextValue(stored.data.updated_at)) : undefined)),
    incident: mapStoredIncident({ id: stored.id, data }, changes.orderNumber),
  };
}

export async function updateIncidentStatus(changes: IncidentStatusChanges, actor: AuthUser | null = null) {
  const update = await incidentStatusUpdate(changes, actor);
  if (!update) return null;
  await update.statement;
  return update.incident;
}

export async function deleteStoredIncident(selector: IncidentSelector) {
  const stored = findStoredIncident(await readAllIncidentRows(), selector);
  if (!stored) return null;
  const removal = getDb().delete(incidentRecords).where(eq(incidentRecords.id, stored.id)).toSQL();
  await env.DB.batch([
    env.DB.prepare(removal.sql).bind(...removal.params),
    env.DB.prepare("DELETE FROM store_pickup_queue WHERE id = ? AND collected_at IS NULL").bind('incidencia:' + stored.id),
  ]);
  try {
    const images = JSON.parse(
      incidentTextValue(stored.data.images_json) || '[]',
    ) as Array<{ key?: string }>;
    for (const image of images) {
      if (!image.key) continue;
      await env.DB.prepare(
        'DELETE FROM incident_image_chunks WHERE image_id = ?',
      )
        .bind(image.key)
        .run();
      await env.DB.prepare('DELETE FROM incident_images WHERE id = ?')
        .bind(image.key)
        .run();
    }
  } catch {
    // La incidencia ya se ha eliminado; una imagen antigua no debe bloquearlo.
  }
  return {
    deleted: true,
    id: stored.id,
    orderNumber: incidentTextValue(stored.data.order_number),
  };
}
