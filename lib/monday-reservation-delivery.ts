import { mondayRequest } from '@/lib/monday-client';
import { MONDAY_BOARDS, MONDAY_RESERVATION_COLUMNS } from '@/lib/monday-config';
import { deliveredReservationLabel } from '@/lib/reservation-preparation';

export async function mondayReservationDelivery(token: string) {
  const board = MONDAY_BOARDS[0].id;
  const column = MONDAY_RESERVATION_COLUMNS.status;
  const metadata = await mondayRequest(
    'query ($board:[ID!]!, $column:[String!]) { boards(ids:$board) { columns(ids:$column) { settings_str } } }',
    { board: [board], column: [column] }, token,
  ) as { boards?: Array<{ columns?: Array<{ settings_str?: string }> }> };
  const settings = JSON.parse(metadata.boards?.[0]?.columns?.[0]?.settings_str || '{}') as { labels?: Record<string, string> };
  const label = deliveredReservationLabel(Object.values(settings.labels ?? {}));
  if (!label) throw new Error('No se encontró el estado Reserva Entregada / Enviada en Monday.');
  const endDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
  const values = JSON.stringify({ [column]: { label }, [MONDAY_RESERVATION_COLUMNS.endDate]: { date: endDate } });
  return { label, async deliver(item: string) {
    const result = await mondayRequest(
      'mutation ($board:ID!, $item:ID!, $values:JSON!) { change_multiple_column_values(board_id:$board, item_id:$item, column_values:$values, create_labels_if_missing:false) { id } }',
      { board, item, values }, token,
    ) as { change_multiple_column_values?: { id?: string } };
    if (result.change_multiple_column_values?.id !== item) throw new Error('Actualización no confirmada en Monday.');
  } };
}
