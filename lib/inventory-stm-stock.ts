import { inventoryStockCode } from './inventory-catalog.ts';

const codeHeaders = ['CODIGODEBARRAS', 'CODIGOBARRAS', 'CODBARRAS', 'BARCODE', 'AECOC', 'EAN', 'BARRAS'];
const quantityHeaders = ['EXISTENCIAS', 'EXISTENCIA', 'STOCK', 'STOCKACTUAL', 'CANTIDAD', 'UNIDADES'];

export function parseStmStockRows(rows: string[][]): Array<[string, number]> {
  const normalize = (value: string) => String(value ?? '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const header = rows.map((row) => row.map(normalize)).findIndex((row) =>
    row.some((field) => codeHeaders.includes(field)) && row.some((field) => quantityHeaders.includes(field)));
  if (header < 0)
    throw new Error('El listado de STM debe incluir una columna Código de barras y otra de Existencias.');
  const fields = rows[header].map(normalize);
  const codeIndex = fields.findIndex((key) => codeHeaders.includes(key));
  const quantityIndex = fields.findIndex((key) => quantityHeaders.includes(key));
  const report = fields[codeIndex] === 'BARRAS' && !fields[codeIndex + 1] && fields.includes('MEDIDA');
  const stock = new Map<string, number>();
  for (let i = header + 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.map(normalize)[codeIndex] === fields[codeIndex]) continue;
    const code = String((report && row[codeIndex + 1]) || row[codeIndex] || '').trim();
    const amount = String(row[quantityIndex] ?? '').trim().replace(',', '.');
    if (report && !code) continue;
    if (!code || !amount || !Number.isSafeInteger(Number(amount)))
      throw new Error(`Revisa el código y las existencias de la fila ${i + 1}.`);
    const key = inventoryStockCode(code);
    if (!key || (stock.has(key) && stock.get(key) !== Number(amount)))
      throw new Error(`Código inválido o con cantidades distintas: ${code}.`);
    stock.set(key, Number(amount));
  }
  if (!stock.size) throw new Error('El listado no contiene referencias con existencias.');
  return [...stock];
}
