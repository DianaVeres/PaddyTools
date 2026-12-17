import assert from 'node:assert/strict';
import {
  buildEmailLink,
  buildWhatsAppLink,
  isValidEmail,
  normalizeWhatsAppPhone,
} from '../lib/contact-links.ts';

assert.equal(normalizeWhatsAppPhone('612 345 678'), '34612345678');
assert.equal(normalizeWhatsAppPhone('+34 612 345 678'), '34612345678');
assert.equal(normalizeWhatsAppPhone('0034 612 345 678'), '34612345678');
assert.equal(normalizeWhatsAppPhone('12345'), null);
assert.equal(isValidEmail(' cliente@example.com '), true);
assert.equal(isValidEmail('cliente+tienda@example.es'), true);
assert.equal(isValidEmail('cliente@example'), false);
assert.equal(isValidEmail('cliente @example.com'), false);

const email = buildEmailLink(
  ' cliente@example.com ',
  'Pedido PA123 preparado',
  'Hola Ana & José\nSeguimiento A+B',
);
assert.match(email, /^mailto:cliente@example\.com\?/);
assert.match(email, /subject=Pedido%20PA123%20preparado/);
assert.match(email, /body=Hola%20Ana%20%26%20Jos%C3%A9%0D%0ASeguimiento%20A%2BB/);
assert.equal(buildEmailLink('correo-invalido', 'Asunto', 'Texto'), null);

assert.equal(
  buildWhatsAppLink('612 345 678', 'Pedido PA123 preparado'),
  'https://wa.me/34612345678?text=Pedido%20PA123%20preparado',
);
assert.equal(buildWhatsAppLink('12345', 'Texto'), null);

console.log('Enlaces de contacto verificados.');
