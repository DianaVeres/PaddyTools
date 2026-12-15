import { desc, eq, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { incidentRecords } from '@/db/schema';
import { needsIncidentShipment } from '@/lib/incident-preparation';
import { incidentReferenceCandidates } from '@/lib/global-search';
import {
  decodeIncidentRow,
  incidentTextValue,
  mapStoredIncident,
  readAllIncidentRows,
} from '@/lib/incident-store';

export async function listIncidents(scope: 'all' | 'pickups' | 'shipments') {
  const rows = await readAllIncidentRows();
  const selected =
    scope === 'pickups'
      ? rows.filter((row) => Boolean(Number(row.data.pickup_school)))
      : rows;
  const incidents = selected.map((row) => mapStoredIncident(row));
  return scope === 'shipments' ? incidents.filter(needsIncidentShipment) : incidents;
}

export async function findIncidents(id: string, number: string) {
  const candidates = incidentReferenceCandidates(number);
  if (!id && !candidates.length)
    return { found: false, incident: null, incidents: [] };

  // Scan references without reading the incident payloads. Keep non-ASCII
  // references for the JavaScript comparison because SQLite upper() is ASCII-only.
  const where = id ? eq(incidentRecords.id, id) : sql`rowid IN (
    SELECT rowid FROM ${incidentRecords}
    WHERE upper(${incidentRecords.orderNumber}) IN ${candidates}
      OR ${incidentRecords.orderNumber} GLOB '*[^ -~]*'
  )`;
  const rows = await getDb().select().from(incidentRecords).where(where)
    .orderBy(desc(incidentRecords.updatedAt), sql`rowid DESC`);
  const matches = rows.map(decodeIncidentRow).filter((row) =>
    id || candidates.includes(incidentTextValue(row.data.order_number).toUpperCase()),
  );
  if (!matches.length)
    return { found: false, incident: null, incidents: [] };
  const incidents = matches.map((row) => mapStoredIncident(row, number));
  return {
    found: true,
    incident: incidents[0],
    incidents,
  };
}
