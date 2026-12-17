import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import {
  STORE_OPERATOR_PAGE,
  STORE_SESSION_EMAIL,
} from '@/lib/session-operator';
import { isPublicApiRequest } from '@/lib/api-access';
import {
  hasTechnicalOnlyAccess,
  usesDashboardPermissions,
} from '@/lib/technical-sheet-access';
import { isPermissionsAdmin, moduleForPath } from '@/lib/module-permissions';

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith('/api/');
  const isTechnicalApi = pathname === '/api/technical-sheets';
  const isTechnicalPage = pathname.replace(/\/$/, '') === '/fichas-tecnicas';
  if (
    pathname.startsWith('/api/auth/') &&
    isPublicApiRequest(pathname, request.method)
  )
    return NextResponse.next();

  const user = await getSessionUser(request);
  if (pathname === STORE_OPERATOR_PAGE && user?.email !== STORE_SESSION_EMAIL)
    return NextResponse.redirect(new URL(user ? '/' : '/login', request.url));
  if (
    user?.email === STORE_SESSION_EMAIL &&
    !user.operator &&
    pathname !== STORE_OPERATOR_PAGE &&
    pathname !== '/api/auth/operator' &&
    !isPublicApiRequest(pathname, request.method)
  ) {
    if (isApi)
      return NextResponse.json(
        {
          code: 'STORE_OPERATOR_REQUIRED',
          error: 'Selecciona tu nombre para continuar en PaddyTools.',
        },
        { status: 403 },
      );
    const selection = new URL(STORE_OPERATOR_PAGE, request.url);
    selection.searchParams.set('next', pathname + request.nextUrl.search);
    return NextResponse.redirect(selection);
  }
  if (
    (isTechnicalApi || isTechnicalPage) &&
    !user?.permissions.includes('fichas')
  ) {
    if (!isApi)
      return NextResponse.redirect(
        new URL(user ? '/' : '/login?next=/fichas-tecnicas', request.url),
      );
    if (user)
      return NextResponse.json(
        { error: 'No tienes acceso a Fichas técnicas.' },
        { status: 403 },
      );
  }
  if (
    hasTechnicalOnlyAccess(user?.email) &&
    !usesDashboardPermissions(user?.email)
  ) {
    if (isTechnicalApi || isTechnicalPage) return NextResponse.next();
    if (
      user?.permissions.includes('fabricacion') &&
      moduleForPath(pathname) === 'fabricacion'
    )
      return NextResponse.next();
    if (isApi)
      return NextResponse.json(
        { error: 'Tu cuenta solo tiene acceso a Fichas técnicas.' },
        { status: 403 },
      );
    if (user?.permissions.includes('fichas'))
      return NextResponse.redirect(new URL('/fichas-tecnicas', request.url));
    if (user?.permissions.includes('fabricacion'))
      return NextResponse.redirect(new URL('/orden-fabricacion', request.url));
    return new NextResponse('Esta cuenta no tiene módulos habilitados.', {
      status: 403,
    });
  }
  if (isPublicApiRequest(pathname, request.method)) return NextResponse.next();
  if (!user && pathname.startsWith('/tic'))
    return NextResponse.redirect(new URL('/login?next=/tic', request.url));
  if (
    (pathname.startsWith('/tic') || pathname.startsWith('/api/tic/')) &&
    !isPermissionsAdmin(user?.email)
  )
    return NextResponse.json(
      { error: 'Solo Administración puede gestionar permisos.' },
      { status: user ? 403 : 401 },
    );
  if (
    user &&
    pathname.replace(/\/$/, '') === '/preparar-pedidos' &&
    !user.permissions.includes('pedidos')
  ) {
    if (user.permissions.includes('reservas'))
      return NextResponse.redirect(new URL('/preparar-reservas', request.url));
    if (user.permissions.includes('incidencias'))
      return NextResponse.redirect(
        new URL('/incidencias/preparar', request.url),
      );
  }
  const requiredModule = moduleForPath(pathname);
  const packingLookup =
    request.method === 'GET' &&
    user?.permissions.includes('packing') &&
    ['/api/search', '/api/monday', '/api/incidents'].includes(pathname) &&
    Boolean(request.nextUrl.searchParams.get('number')) &&
    !request.nextUrl.searchParams.has('scope') &&
    !request.nextUrl.searchParams.has('id');
  const pickupAccess =
    user?.permissions.includes('recogidas') &&
    pathname === '/api/incidents' &&
    (request.method === 'PATCH' ||
      (request.method === 'GET' &&
        request.nextUrl.searchParams.get('scope') === 'pickups'));
  if (
    user &&
    requiredModule &&
    !user.permissions.includes(requiredModule) &&
    !packingLookup &&
    !pickupAccess
  )
    return NextResponse.json(
      { error: 'No tienes acceso a este módulo.' },
      { status: 403 },
    );
  if (!isApi || isPublicApiRequest(pathname, request.method))
    return NextResponse.next();
  if (user) return NextResponse.next();

  return NextResponse.json(
    { error: 'Debes iniciar sesión para acceder a PaddyTools.' },
    { status: 401 },
  );
}

export const config = {
  matcher: [
    '/api/:path*',
    '/',
    '/seleccionar-personal',
    '/recogidas-tienda',
    '/orden-fabricacion/:path*',
    '/tic/:path*',
    '/fichas-tecnicas/:path*',
    '/preparar-pedidos/:path*',
    '/gestionar-devoluciones/:path*',
    '/preparar-reservas/:path*',
    '/incidencias/:path*',
    '/incidencias-app.html',
    '/packing-list/:path*',
    '/hotline/:path*',
    '/kpis/:path*',
    '/inventarios/:path*',
  ],
};
