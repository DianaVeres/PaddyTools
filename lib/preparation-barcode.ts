import { NextResponse } from 'next/server';
import { inArray } from 'drizzle-orm';
import { getDb } from '@/db';
import { inventoryCatalog } from '@/db/schema';
import { inventoryCodeCandidates, normalizeInventoryCode } from '@/lib/inventory-catalog';

export async function prepareCatalogBarcode(input: string | null) {
  const codes = inventoryCodeCandidates(input);
  if (!codes.length) return NextResponse.json({ error: 'Introduce el código de barras.' }, { status: 400 });

  const products = await getDb().select({
    code: inventoryCatalog.code,
    article: inventoryCatalog.article,
    size: inventoryCatalog.size,
  }).from(inventoryCatalog).where(inArray(inventoryCatalog.code, codes));
  const exact = products.find((product) => product.code === normalizeInventoryCode(input));
  const variants = new Map(products.map((product) => [JSON.stringify([product.article, product.size]), product]));
  const product = exact ?? (variants.size === 1 ? products[0] : undefined);
  if (!product) return NextResponse.json({
    error: products.length ? 'El código coincide con varias prendas.' : 'Código no encontrado en el catálogo.',
  }, { status: products.length ? 409 : 404 });
  return NextResponse.json({ article: product.article, size: product.size });
}

