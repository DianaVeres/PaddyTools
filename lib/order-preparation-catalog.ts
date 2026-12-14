import { inventoryCodeCandidates } from './inventory-catalog.ts';

export type PreparationCatalogRow = {
  code: string;
  article: string;
  color: string;
  colorDescription: string;
  size: string;
  sourceCode: string;
};
export type PreparationCatalogItem = { sku: string; size: string };

const normalizedText = (value: unknown) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]/gi, '')
    .toUpperCase();

const normalizedSize = (value: unknown) =>
  normalizedText(value).replace(/^(?:TALLA|T)(?=\d)/, '');

function compatibleText(left: unknown, right: unknown) {
  const a = normalizedText(left);
  const b = normalizedText(right);
  if (!a || !b) return false;
  return (
    a === b ||
    (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a)))
  );
}

export function preparationSkuParts(sku: string) {
  const parts = String(sku || '')
    .split('/')
    .map((part) => part.trim());
  return {
    article: normalizedText(parts[1] || parts[0]),
    color: normalizedText(parts[2]),
    size: normalizedText(parts.at(-1)),
  };
}

export function indexPreparationCatalog(rows: PreparationCatalogRow[]) {
  const byArticle = new Map<string, PreparationCatalogRow[]>();
  for (const row of rows) {
    const article = normalizedText(row.article);
    const matches = byArticle.get(article);
    if (matches) matches.push(row);
    else byArticle.set(article, [row]);
  }
  return byArticle;
}

export function barcodesForPreparationItem(
  item: PreparationCatalogItem,
  catalog: ReturnType<typeof indexPreparationCatalog>,
) {
  const sku = preparationSkuParts(item.sku);
  if (!sku.article) return [];
  const rows = catalog.get(sku.article) ?? [];
  const expectedSize = normalizedSize(item.size) || normalizedSize(sku.size);
  const articleRows = expectedSize ? rows.filter((row) => normalizedSize(row.size) === expectedSize) : rows;
  const exactColorRows = articleRows.filter((row) =>
    [row.color, row.colorDescription].some(
      (value) => normalizedText(value) === sku.color,
    ),
  );
  const matchingRows =
    !sku.color || exactColorRows.length
      ? sku.color
        ? exactColorRows
        : articleRows
      : articleRows.filter((row) =>
          [row.color, row.colorDescription].some((value) =>
            compatibleText(value, sku.color),
          ),
        );
  const codes = new Set<string>();
  matchingRows.forEach((row) => {
    [row.code, row.sourceCode].forEach((value) => {
      inventoryCodeCandidates(value).forEach((code) => codes.add(code));
    });
  });
  return [...codes];
}

export function indexPreparationBarcodes<T extends { barcodes: string[] }>(items: readonly T[]) {
  const byCode = new Map<string, { item: T; position: number }>();
  items.forEach((item, position) => {
    for (const barcode of item.barcodes) {
      for (const code of inventoryCodeCandidates(barcode)) {
        if (!byCode.has(code)) byCode.set(code, { item, position });
      }
    }
  });
  return byCode;
}

export function findPreparationItemByBarcode<T>(
  byCode: ReadonlyMap<string, { item: T; position: number }>,
  scanned: unknown,
) {
  let first: { item: T; position: number } | undefined;
  for (const code of inventoryCodeCandidates(scanned)) {
    const match = byCode.get(code);
    if (match && (!first || match.position < first.position)) first = match;
  }
  return first?.item;
}
