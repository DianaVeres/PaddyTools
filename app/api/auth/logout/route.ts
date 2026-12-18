/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de autenticación.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextResponse } from 'next/server';
import { deleteSession, expiredSessionCookie } from '@/lib/auth';

/** Crea o ejecuta datos de autenticación tras validar la solicitud y los permisos. */
export async function POST(request: Request) {
  await deleteSession(request);
  const response = NextResponse.json({ ok: true });
  response.headers.set('Set-Cookie', expiredSessionCookie());
  return response;
}
