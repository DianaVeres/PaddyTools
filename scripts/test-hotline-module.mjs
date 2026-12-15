import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  splitSpanishHotlineReply,
  storedHotlineIncoming,
  storedHotlineReply,
  withSpanishHotlineInstruction,
} from '../lib/hotline-language.ts';
import { historicalHotlineReferences } from '../lib/hotline-backfill.ts';

const root = resolve(import.meta.dirname, '..');
const read = (path) =>
  readFileSync(resolve(root, path), 'utf8').replace(/\r\n/g, '\n');
const page = read('app/hotline/page.tsx');
const gateway = read('lib/hotline-gateway.ts');
const config = read('wrangler.independent.jsonc');

for (const fragment of [
  'Asistente',
  'Registro',
  'Plantillas',
  'Análisis',
  '/api/hotline/analyze',
  '/api/hotline/cases',
  '/api/hotline/templates',
  'Guardar contacto',
  'Cupones',
  'TicketPercent',
  'https://paddy.es/wp-admin/edit.php?post_type=shop_coupon&legacy_coupon_menu=1',
  'target="_blank"',
  'rel="noopener noreferrer"',
  'Nueva plantilla',
  "beginAutomaticWork(\n      HOTLINE_TIMER_KEY,\n      'correos'",
  'completeAutomaticWork(HOTLINE_TIMER_KEY',
  'Medición activa desde',
  'Traducción al castellano',
  'Respuesta en castellano',
  'Respuesta en inglés',
  'Copiar respuesta en inglés',
  'withSpanishHotlineInstruction(guidance)',
  'storedHotlineIncoming(',
  'storedHotlineReply(',
  'Ver ficha del pedido',
  'hotlineOrderReference',
  'setViewingOrder(reference)',
  'iframe src={`/?order=${encodeURIComponent(viewingOrder)}&embedded=1`}',
  'const reference = orderReference.trim().toUpperCase()',
  'asunto: savedSubject',
  "? `[${reference}] ${subject.trim() || 'Contacto Hotline'}`",
  'Contacto guardado y vinculado en el bloque Hotline.',
]) {
  if (!page.includes(fragment))
    throw new Error(`El módulo Hotline ha perdido: ${fragment}`);
}
if (page.includes("fetch('/api/order-notes'"))
  throw new Error(
    'Hotline no debe duplicar sus contactos en Notas de seguimiento.',
  );
const historicalReferences = historicalHotlineReferences({
  asunto: 'Consulta PA 51206 y reserva 11575',
  consulta: 'También pregunta por IPA-46505 y RPA 49955.',
  respuesta: 'Respondido sobre pedido 50456.',
});
for (const reference of [
  'PA51206',
  'R11575',
  'IPA46505',
  'RPA49955',
  'PA50456',
])
  if (!historicalReferences.includes(reference))
    throw new Error(`Hotline no recupera la referencia antigua ${reference}.`);
const dashboard = read('app/page.tsx');
for (const fragment of [
  "initialParams.get('order')",
  'await search(undefined, initialOrder)',
])
  if (!dashboard.includes(fragment))
    throw new Error(
      `La ficha de Hotline no abre el pedido automáticamente: ${fragment}`,
    );

const saved = page.indexOf(
  "if (!response.ok) throw new Error(data.error || 'No se pudo guardar el contacto.')",
);
const completed = page.indexOf('await completeAutomaticWork(HOTLINE_TIMER_KEY');
if (saved < 0 || completed < saved)
  throw new Error(
    'Hotline termina el contador antes de confirmar el guardado del contacto.',
  );

for (const fragment of [
  "new Set(['analyze', 'cases', 'templates'])",
  'HOTLINE_SERVICE',
  'service.fetch',
  'request.arrayBuffer()',
]) {
  if (!gateway.includes(fragment))
    throw new Error(`La conexión privada de Hotline ha perdido: ${fragment}`);
}

if (!config.includes('"service": "paddy-hotline"'))
  throw new Error(
    'Cloudflare no tiene configurado el servicio privado Hotline.',
  );

const instruction = withSpanishHotlineInstruction(
  'Incluye el número de pedido.',
);
if (!instruction.includes('RESPUESTA EN CASTELLANO:'))
  throw new Error('Hotline no obliga a generar la respuesta en castellano.');
if (!instruction.includes('RESPONSE IN ENGLISH:'))
  throw new Error('Hotline no obliga a generar la respuesta en inglés.');
if (!instruction.includes('máximo 120 palabras'))
  throw new Error(
    'Hotline ha perdido el límite que agiliza la respuesta bilingüe.',
  );

const localized = splitSpanishHotlineReply(`TRADUCCIÓN AL CASTELLANO:
Hola, necesito cambiar la talla.

RESPUESTA EN CASTELLANO:
Hola. Te indicamos cómo realizar el cambio.

RESPONSE IN ENGLISH:
Hello. We will explain how to make the exchange.`);
if (localized.translation !== 'Hola, necesito cambiar la talla.')
  throw new Error('Hotline no separa la traducción del mensaje original.');
if (localized.reply !== 'Hola. Te indicamos cómo realizar el cambio.')
  throw new Error('Hotline no separa la respuesta en castellano.');
if (
  localized.englishReply !== 'Hello. We will explain how to make the exchange.'
)
  throw new Error('Hotline no separa la respuesta en inglés.');
if (!storedHotlineIncoming('Hello', localized.translation).includes('Hello'))
  throw new Error('Hotline no conserva el mensaje original al guardar.');
if (
  !storedHotlineReply(localized.reply, localized.englishReply).includes(
    'RESPONSE IN ENGLISH:',
  )
)
  throw new Error('Hotline no conserva las dos respuestas al guardar.');

console.log('Módulo Hotline y conexión privada verificados.');
