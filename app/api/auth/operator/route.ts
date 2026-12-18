/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de autenticación.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextResponse } from 'next/server';
import { getSessionUser, getStoreOperator, listStoreOperators, setStoreOperator } from '@/lib/auth';
import { STORE_SESSION_EMAIL } from '@/lib/session-operator';

/** Consulta y devuelve datos de autenticación tras validar la solicitud y los permisos. */
export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (user?.email !== STORE_SESSION_EMAIL)
    return NextResponse.json({ error: 'Disponible para la sesión de Tienda.' }, { status: user ? 403 : 401 });
  return NextResponse.json({ operators: await listStoreOperators(), operator: user.operator ?? null });
}

/** Sustituye o confirma datos de autenticación tras validar la solicitud y los permisos. */
export async function PUT(request: Request) {
  const user = await getSessionUser(request);
  if (user?.email !== STORE_SESSION_EMAIL)
    return NextResponse.json({ error: 'Disponible para la sesión de Tienda.' }, { status: user ? 403 : 401 });
  const body = await request.json().catch(() => null) as { email?: unknown } | null;
  if (typeof body?.email !== 'string')
    return NextResponse.json({ error: 'Selecciona un usuario.' }, { status: 400 });
  const email = body.email.trim().toLowerCase();
  const operator = email ? await getStoreOperator(email) : null;
  if (email && !operator)
    return NextResponse.json({ error: 'Selecciona una persona dada de alta en Tienda.' }, { status: 400 });
  if (!await setStoreOperator(request, operator?.email ?? null))
    return NextResponse.json({ error: 'Vuelve a iniciar sesión en Tienda.' }, { status: 401 });
  return NextResponse.json({ operator: operator ?? null });
}
