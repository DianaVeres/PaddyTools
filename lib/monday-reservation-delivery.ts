import { mondayRequest } from './monday-client.ts';
import { MONDAY_BOARDS, MONDAY_RESERVATION_COLUMNS } from './monday-config.ts';
import { deliveredReservationLabel, isDeliveredReservation, reservationPendingUnits } from './reservation-preparation.ts';
import { searchKey } from './global-search.ts';

export async function mondayReservationDelivery(token: string) {
  const board = MONDAY_BOARDS[0].id;
  const column = MONDAY_RESERVATION_COLUMNS.status;
  const metadata = await mondayRequest(
    'query ($board:[ID!]!) { boards(ids:$board) { columns { id title type settings_str } } }',
    { board: [board] }, token,
  ) as { boards?: Array<{ columns?: Array<{ id: string; title: string; type: string; settings_str?: string }> }> };
  const columns = metadata.boards?.[0]?.columns ?? [];
  const settings = JSON.parse(columns.find((item) => item.id === column)?.settings_str || '{}') as { labels?: Record<string, string> };
  const label = deliveredReservationLabel(Object.values(settings.labels ?? {}));
  if (!label) throw new Error('No se encontró el estado Reserva Entregada / Enviada en Monday.');
  const sent = columns.find((item) => searchKey(item.title) === 'U ENVIADAS' && item.type === 'numbers');
  const pending = columns.find((item) => searchKey(item.title) === 'U PENDIENTES');
  if (!sent || !pending || !['numbers', 'formula'].includes(pending.type))
    throw new Error('No se pudieron identificar las columnas de unidades de Monday.');
  const endDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
  return { label, async deliver(row: { id: string; status: string; units: string; sentUnits: string; pending: string }) {
    if (isDeliveredReservation(row.status)) return;
    const quantity = reservationPendingUnits(row);
    const previous = row.sentUnits.trim() ? Number(row.sentUnits) : Math.max(0, Number(row.units) - quantity);
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || !Number.isSafeInteger(previous) || previous < 0 ||
      !Number.isSafeInteger(previous + quantity))
      throw new Error('Las unidades de la reserva en Monday no son válidas.');
    const values = JSON.stringify({
      [sent.id]: previous + quantity,
      ...(pending.type === 'numbers' ? { [pending.id]: 0 } : {}),
      [column]: { label },
      [MONDAY_RESERVATION_COLUMNS.endDate]: { date: endDate },
    });
    const item = row.id;
    const result = await mondayRequest(
      'mutation ($board:ID!, $item:ID!, $values:JSON!) { change_multiple_column_values(board_id:$board, item_id:$item, column_values:$values, create_labels_if_missing:false) { id } }',
      { board, item, values }, token,
    ) as { change_multiple_column_values?: { id?: string } };
    if (result.change_multiple_column_values?.id !== item) throw new Error('Actualización no confirmada en Monday.');
  } };
}
