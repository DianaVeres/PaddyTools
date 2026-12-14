import { mondayRequest } from './monday-client.ts';
import { MONDAY_BOARDS, MONDAY_RESERVATION_COLUMNS } from './monday-config.ts';
import { deliveredReservationLabel, isDeliveredReservation, reservationPendingUnits, STORE_PICKUP_PREPARED_STATUS } from './reservation-preparation.ts';
import { searchKey } from './global-search.ts';

async function changeReservationValues(token: string, item: string, values: Record<string, unknown>, createLabels = false) {
  const result = await mondayRequest(
    'mutation ($board:ID!, $item:ID!, $values:JSON!, $createLabels:Boolean!) { change_multiple_column_values(board_id:$board, item_id:$item, column_values:$values, create_labels_if_missing:$createLabels) { id } }',
    { board: MONDAY_BOARDS[0].id, item, values: JSON.stringify(values), createLabels }, token,
  ) as { change_multiple_column_values?: { id?: string } };
  if (result.change_multiple_column_values?.id !== item) throw new Error('Actualización no confirmada en Monday.');
}

export async function markMondayReservationPrepared(row: { id: string; status: string }, token: string) {
  if (isDeliveredReservation(row.status) || searchKey(row.status) === STORE_PICKUP_PREPARED_STATUS) return;
  await changeReservationValues(token, row.id, {
    [MONDAY_RESERVATION_COLUMNS.status]: { label: STORE_PICKUP_PREPARED_STATUS },
  }, true);
}

export async function restoreMondayReservationToPrepare(row: { id: string; status: string }, token: string) {
  if (searchKey(row.status) === 'PARA PREPARAR') return;
  await changeReservationValues(token, row.id, {
    [MONDAY_RESERVATION_COLUMNS.status]: { label: 'PARA PREPARAR' },
  });
}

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
  const pod = columns.find((item) => searchKey(item.title) === 'POD ENTREGADO');
  const endDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
  return { label, async deliver(row: { id: string; status: string; units: string; sentUnits: string; pending: string }, storePickup = false) {
    const values: Record<string, unknown> = {};
    if (storePickup && pod) {
      if (pod.type === 'status' || pod.type === 'color') values[pod.id] = { label: 'OK' };
      else if (pod.type === 'dropdown') values[pod.id] = { labels: ['OK'] };
      else if (pod.type === 'text') values[pod.id] = 'OK';
      else throw new Error('POD ENTREGADO debe ser una columna de estado, desplegable o texto.');
    }
    if (!isDeliveredReservation(row.status)) {
      const quantity = reservationPendingUnits(row);
      const previous = row.sentUnits.trim() ? Number(row.sentUnits) : Math.max(0, Number(row.units) - quantity);
      if (!Number.isSafeInteger(quantity) || quantity <= 0 || !Number.isSafeInteger(previous) || previous < 0 ||
        !Number.isSafeInteger(previous + quantity))
        throw new Error('Las unidades de la reserva en Monday no son válidas.');
      values[sent.id] = previous + quantity;
      if (pending.type === 'numbers') values[pending.id] = 0;
      values[column] = { label };
      values[MONDAY_RESERVATION_COLUMNS.endDate] = { date: endDate };
    }
    if (!Object.keys(values).length) return;
    await changeReservationValues(token, row.id, values);
  } };
}
