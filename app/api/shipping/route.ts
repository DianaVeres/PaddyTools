/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de envíos.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextRequest, NextResponse } from 'next/server';
import { findPackingListMatches } from '@/lib/packing-list-store';

const normalize = (value: string) =>
  value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

/** Consulta y devuelve datos de envíos tras validar la solicitud y los permisos. */
export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get('order') ?? '';
  const reference = normalize(query);
  if (!reference)
    return NextResponse.json(
      { error: 'Introduce un número de pedido.' },
      { status: 400 },
    );
  try {
    const matches = await findPackingListMatches(reference, request.nextUrl.searchParams.get('exact') === '1');
    return NextResponse.json({
      order: query,
      matches,
      source: 'Paddy Packing List',
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? `No se pudo consultar Paddy Packing List: ${error.message}`
            : 'No se pudo consultar Paddy Packing List.',
      },
      { status: 502 },
    );
  }
}
