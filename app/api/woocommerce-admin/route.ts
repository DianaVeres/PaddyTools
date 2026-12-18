/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de WooCommerce.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';

const PADDY_WORDPRESS_ADMIN = 'https://paddy.es/wp-admin/';

/** Consulta y devuelve datos de WooCommerce tras validar la solicitud y los permisos. */
export async function GET(request: NextRequest) {
  const sessionUser = await getSessionUser(request);
  if (!sessionUser)
    return NextResponse.json(
      { error: 'Debes iniciar sesión.' },
      { status: 401 },
    );

  return NextResponse.redirect(PADDY_WORDPRESS_ADMIN);
}
