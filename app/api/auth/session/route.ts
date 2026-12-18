/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de autenticación.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';

/** Consulta y devuelve datos de autenticación tras validar la solicitud y los permisos. */
export async function GET(request: Request) {
  const user = await getSessionUser(request);
  return user ? NextResponse.json({ user }) : NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
}
