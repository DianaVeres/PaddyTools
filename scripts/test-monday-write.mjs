import assert from 'node:assert/strict';
import { createMondayReservation, mondayReservationValues } from '../lib/monday-write.ts';

import { markMondayReservationPrepared, mondayReservationDelivery, restoreMondayReservationToPrepare } from '../lib/monday-reservation-delivery.ts';

import { canPrepareReservation, isStorePickupReservation } from '../lib/reservation-preparation.ts';

const legacy = { status: 'PARA PREPARAR', units: '2', pending: '0', sentUnits: '0' };
assert.equal(canPrepareReservation(legacy), true);
assert.equal(canPrepareReservation({ ...legacy, status: 'PREPARADA PARA RECOGER' }), true);
assert.equal(canPrepareReservation({ ...legacy, status: 'ENTREGADO/ENVIADO' }), false);
assert.equal(canPrepareReservation({ ...legacy, sentUnits: '2' }), false);
assert.equal(isStorePickupReservation('Recogida en tienda Paddy'), true);
assert.equal(isStorePickupReservation('Entrega en la tienda'), true);
assert.equal(isStorePickupReservation('Recogida en tienda, entrega en colegio'), false);

const originalFetch = globalThis.fetch;
try {
  let created;
  let delivered;
  let mutationCount = 0;
  let createLabels;
  globalThis.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    if (request.query.includes('create_item')) {
      created = JSON.parse(request.variables.values);
      return Response.json({ data: { create_item: { id: '789' } } });
    }
    if (request.query.includes('change_multiple_column_values')) {
      mutationCount++;
      createLabels = request.variables.createLabels;
      delivered = JSON.parse(request.variables.values);
      return Response.json({ data: { change_multiple_column_values: { id: '789' } } });
    }
    if (request.query.includes('items(ids:$ids)')) return Response.json({ data: { items: [] } });
    if (request.query.includes('boards(ids:$id)') || request.query.includes('boards(ids:$board)')) {
      return new Response(
        JSON.stringify({
          data: {
            boards: [
              {
                columns: [
                  { id: 'sent', title: 'U. ENVIADAS', type: 'numbers' },
                  { id: 'pending', title: 'U. PENDIENTES', type: 'numbers' },
                  { id: 'pod', title: 'POD ENTREGADO', type: 'status' },
                  { id: 'color_mm455nq5', title: 'Estado', type: 'status',
                    settings_str: JSON.stringify({ labels: { 1: 'ENTREGADO/ENVIADO' } }) },
                ],
              },
            ],
          },
        }),
        { status: 200 },
      );
    }
    throw new Error('Consulta inesperada');
  };

  const values = await mondayReservationValues(
    {
      customerId: '123',
      school: 'PURISIMA',
      date: '2026-11-02',
      articleId: '456',
      size: '10',
      units: 2,
      sentUnits: 1,
      pending: 1,
      status: 'PARA PREPARAR',
    },
    'TOKEN',
  );
  assert.deepEqual(values.board_relation_mm458cjj, { item_ids: [123] });
  assert.deepEqual(values.color_mm45f745, { label: 'PURISIMA' });
  assert.deepEqual(values.date_mm45b8rj, { date: '2026-11-02' });
  assert.deepEqual(values.board_relation_mm45m9w9, { item_ids: [456] });
  assert.equal(values.numeric_mm4574r6, 2);
  assert.equal(values.sent, 1);
  assert.equal(values.pending, 1);

  await createMondayReservation('R789', {
    customerId: '123', units: 3, sentUnits: 1, pending: 2, status: 'PARA PREPARAR', endDate: '2026-11-02',
  }, 'TOKEN');
  assert.equal(created.sent, 0);
  assert.equal(created.pending, 3);
  assert.equal(created.color_mm455nq5, undefined);
  assert.equal(created.date_mm458zp2, undefined);

  const delivery = await mondayReservationDelivery('TOKEN');
  await delivery.deliver({ id: '789', status: '', units: '3', sentUnits: '1', pending: '2' });
  assert.equal(delivered.sent, 3);
  assert.equal(delivered.pending, 0);
  assert.deepEqual(delivered.color_mm455nq5, { label: 'ENTREGADO/ENVIADO' });
  assert.deepEqual(delivered.date_mm458zp2, {
    date: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date()),
  });

  await delivery.deliver({ id: '789', status: 'ENTREGADO/ENVIADO', units: '3', sentUnits: '3', pending: '0' }, true);
  assert.deepEqual(delivered, { pod: { label: 'OK' } });

  await markMondayReservationPrepared({ id: '789', status: 'PARA PREPARAR' }, 'TOKEN');
  assert.deepEqual(delivered, { color_mm455nq5: { label: 'PREPARADA PARA RECOGER' } });
  assert.equal(createLabels, true);
  const afterPreparation = mutationCount;
  await markMondayReservationPrepared({ id: '789', status: 'Preparada para recoger' }, 'TOKEN');
  await markMondayReservationPrepared({ id: '789', status: 'ENTREGADO/ENVIADO' }, 'TOKEN');
  assert.equal(mutationCount, afterPreparation);

  await delivery.deliver({ ...legacy, id: '789', status: 'PREPARADA PARA RECOGER' }, true);
  assert.deepEqual(delivered, {
    pod: { label: 'OK' }, sent: 2, pending: 0,
    color_mm455nq5: { label: 'ENTREGADO/ENVIADO' },
    date_mm458zp2: { date: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date()) },
  });
  assert.equal(createLabels, false);

  await restoreMondayReservationToPrepare({ id: '789', status: 'PREPARADA PARA RECOGER' }, 'TOKEN');
  assert.deepEqual(delivered, { color_mm455nq5: { label: 'PARA PREPARAR' } });
  const afterUndo = mutationCount;
  await restoreMondayReservationToPrepare({ id: '789', status: 'PARA PREPARAR' }, 'TOKEN');
  assert.equal(mutationCount, afterUndo);

  await assert.rejects(
    mondayReservationValues({ school: 'PURISIMA' }, 'TOKEN'),
    /Selecciona un cliente existente/,
  );
} finally {
  globalThis.fetch = originalFetch;
}

console.log('Escritura de Monday verificada.');
