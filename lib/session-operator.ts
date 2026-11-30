export const STORE_SESSION_EMAIL = 'tienda@paddy.es';
export const STORE_OPERATOR_PAGE = '/seleccionar-personal';

export type SessionOperator = { email: string; displayName: string };

export function sessionActor(user: SessionOperator & { operator?: SessionOperator }): SessionOperator {
  return user.operator ?? user;
}
