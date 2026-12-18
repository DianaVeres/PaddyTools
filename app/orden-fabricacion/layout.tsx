/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de orden fabricacion.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { getSessionUser } from '@/lib/auth';

export default async function ManufacturingLayout({ children }: { children: ReactNode }) {
  const requestHeaders = await headers();
  const request = new Request('https://localhost/orden-fabricacion', {
    headers: { cookie: requestHeaders.get('cookie') ?? '' },
  });
  const user = await getSessionUser(request);
  if (!user) redirect('/login');
  if (!user.permissions.includes('fabricacion')) redirect('/');
  return children;
}
