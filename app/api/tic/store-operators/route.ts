/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de administración TIC.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
// MAPA TIC: administración del personal que puede operar en tienda. Toda alta,
// baja o modificación debe conservar la validación de Administración y auditoría.
import { NextResponse } from 'next/server';
import { createStoreOperator, getSessionUser, listStoreOperators } from '@/lib/auth';
import { isPermissionsAdmin } from '@/lib/module-permissions';
import { searchKey } from '@/lib/global-search';

/** Consulta y devuelve datos de administración TIC tras validar la solicitud y los permisos. */
export async function GET(request: Request) {
  if (!isPermissionsAdmin((await getSessionUser(request))?.email))
    return NextResponse.json({ error: 'Solo Administración puede gestionar el personal de Tienda.' }, { status: 403 });
  return NextResponse.json({ operators: await listStoreOperators() });
}

/** Crea o ejecuta datos de administración TIC tras validar la solicitud y los permisos. */
export async function POST(request: Request) {
  if (!isPermissionsAdmin((await getSessionUser(request))?.email))
    return NextResponse.json({ error: 'Solo Administración puede gestionar el personal de Tienda.' }, { status: 403 });
  const body = await request.json().catch(() => null) as { displayName?: unknown } | null;
  const name = typeof body?.displayName === 'string' ? body.displayName.trim().replace(/\s+/g, ' ') : '';
  const key = searchKey(name);
  if (!key || name.length > 100)
    return NextResponse.json({ error: 'Escribe un nombre válido.' }, { status: 400 });
  const created = await createStoreOperator(name, key);
  if (!created) return NextResponse.json({ error: 'Ya existe una persona con ese nombre.' }, { status: 409 });
  return NextResponse.json({ operator: created }, { status: 201 });
}
