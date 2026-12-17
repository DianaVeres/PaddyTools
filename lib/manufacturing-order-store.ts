import { env } from 'cloudflare:workers';

const nextNumber = `WITH existing_numbers AS (
  SELECT upper(trim(order_number)) AS reference FROM manufacturing_orders
), numeric_references AS (
  SELECT CASE WHEN substr(reference, 1, 2) = 'OF'
    THEN ltrim(substr(reference, 3), ' -') ELSE reference END AS digits
  FROM existing_numbers
), manufacturing_sequence AS (
  SELECT coalesce(max(cast(digits AS INTEGER)), 0) + 1 AS next_number
  FROM numeric_references
  WHERE digits <> '' AND digits NOT GLOB '*[^0-9]*'
    AND cast(digits AS INTEGER) BETWEEN 1 AND 9999
), next_order AS (
  SELECT printf('OF%04d', next_number) AS order_number
  FROM manufacturing_sequence WHERE next_number <= 9999
)`;

export async function nextManufacturingOrderNumber() {
  const row = await env.DB.prepare(`${nextNumber} SELECT order_number FROM next_order`)
    .first<{ order_number: string }>();
  return row?.order_number ?? null;
}

export async function insertManufacturingOrder(input: {
  id: string;
  expectedNumber: string;
  article: string;
  garment: string;
  customer: string;
  data: Record<string, unknown>;
  imageData: string;
  createdBy: string;
}) {
  // La asignación y la inserción son una sola escritura de SQLite. Una captura
  // con un número que ya se ha utilizado se vuelve a generar antes de guardar.
  const row = await env.DB.prepare(`${nextNumber}
    INSERT INTO manufacturing_orders
      (id, order_number, article, garment, customer, payload, image_data, created_by, created_at)
    SELECT ?, order_number, ?, ?, ?, json_set(?, '$.orderNumber', order_number), ?, ?, ?
    FROM next_order WHERE order_number = ?
    ON CONFLICT(id) DO NOTHING
    RETURNING order_number`)
    .bind(input.id, input.article, input.garment, input.customer, JSON.stringify(input.data),
      input.imageData, input.createdBy, Date.now(), input.expectedNumber)
    .first<{ order_number: string }>();
  return row?.order_number ?? null;
}
