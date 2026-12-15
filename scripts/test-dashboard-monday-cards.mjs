import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const readSource = (path) =>
  readFileSync(resolve(root, path), 'utf8').replace(/\r\n/g, '\n');
const component = readSource('components/dashboard/monday-cards.tsx');
const page = readSource('app/page.tsx');
const connectedResults = readSource(
  'components/dashboard/connected-results.tsx',
);
const orderLinkedRecords = readSource(
  'components/dashboard/order-linked-records.tsx',
);

for (const fragment of [
  'MondayCards',
  'record.reference',
  'record.customer',
  'record.phone',
  'record.school',
  'record.articleDescription',
  'record.specialDetails',
  'Prenda especial · ID ${record.reference || record.id}',
  "onPrintReservation(record, 'label')",
  "onPrintReservation(record, 'card')",
  'onEmailReservation(record)',
]) {
  if (!component.includes(fragment))
    throw new Error(`Las tarjetas de Monday han perdido: ${fragment}`);
}
if (
  component.includes(
    'record.kind === \'reserva\' && (\n              <div className="reservation-card-actions"',
  )
)
  throw new Error(
    'Las acciones de Monday vuelven a estar limitadas a las reservas.',
  );
if (!page.includes('@/components/dashboard/connected-results'))
  throw new Error('La pantalla no usa los resultados conectados compartidos.');
for (const wrapper of [connectedResults, orderLinkedRecords]) {
  if (!wrapper.includes('@/components/dashboard/monday-cards'))
    throw new Error(
      'Un resultado conectado ha perdido las tarjetas de Monday.',
    );
}
if (page.includes('function MondayCards('))
  throw new Error('La pantalla ha recuperado tarjetas duplicadas de Monday.');

console.log('Tarjetas de Monday verificadas.');
