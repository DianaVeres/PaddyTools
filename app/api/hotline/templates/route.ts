/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de Hotline.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextRequest } from 'next/server';
import { forwardHotlineRequest } from '@/lib/hotline-gateway';

/** Consulta y devuelve datos de Hotline tras validar la solicitud y los permisos. */
export async function GET(request: NextRequest) {
  return forwardHotlineRequest(request, 'templates');
}

/** Crea o ejecuta datos de Hotline tras validar la solicitud y los permisos. */
export async function POST(request: NextRequest) {
  return forwardHotlineRequest(request, 'templates');
}
