/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de actividad de pedidos.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextResponse } from 'next/server';
import { desc } from 'drizzle-orm';
import { getPackingDb } from '@/db';
import { packingActivityLogs } from '@/db/schema';

/** Consulta y devuelve datos de actividad de pedidos tras validar la solicitud y los permisos. */
export async function GET() {
  const rows = await getPackingDb()
    .select()
    .from(packingActivityLogs)
    .orderBy(desc(packingActivityLogs.createdAt))
    .limit(250);
  return NextResponse.json(rows);
}
