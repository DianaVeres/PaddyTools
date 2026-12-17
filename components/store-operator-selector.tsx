'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { STORE_OPERATOR_PAGE, STORE_SESSION_EMAIL, type SessionOperator } from '@/lib/session-operator';

export function StoreOperatorSelector({ required = false }: { required?: boolean }) {
  const pathname = usePathname();
  const [operators, setOperators] = useState<SessionOperator[] | null>(null);
  const [selected, setSelected] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    if (pathname === '/login' || (pathname === STORE_OPERATOR_PAGE && !required)) return;
    const controller = new AbortController();
    setLoadFailed(false);
    setNotice('');
    async function load() {
      const options = { cache: 'no-store' as const, signal: controller.signal };
      if (!required) {
        const session = await fetch('/api/auth/session', options);
        if (!session.ok) return;
        const { user } = await session.json() as { user: { email: string; operator?: SessionOperator } };
        if (user.email !== STORE_SESSION_EMAIL || controller.signal.aborted) return;
        setSelected(user.operator?.email ?? '');
        setOperators((current) => current ?? []);
      }
      const response = await fetch('/api/auth/operator', options);
      if (!response.ok) throw new Error('No se pudo cargar el personal de Tienda.');
      const data = await response.json() as { operators: SessionOperator[]; operator: SessionOperator | null };
      if (controller.signal.aborted) return;
      setOperators(data.operators);
      setSelected(data.operator?.email ?? '');
    }
    void load().catch(() => {
      if (controller.signal.aborted) return;
      setLoadFailed(true);
      setNotice('No se pudo cargar el personal de Tienda.');
    });
    return () => controller.abort();
  }, [loadAttempt, pathname, required]);

  async function choose(email: string) {
    if (saving) return;
    setSaving(true);
    setNotice('');
    try {
      const response = await fetch('/api/auth/operator', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }),
      });
      const result = await response.json() as { operator: SessionOperator | null; error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudo cambiar el operador.');
      setSelected(result.operator?.email ?? '');
      if (!result.operator && !required) window.location.reload();
      if (result.operator && required) {
        const next = new URLSearchParams(window.location.search).get('next') || '/';
        const target = new URL(next.startsWith('/') && !next.startsWith('//') ? next : '/', window.location.origin);
        window.location.replace(target.origin === window.location.origin && target.pathname !== STORE_OPERATOR_PAGE ? target.href : '/');
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'No se pudo cambiar el operador.');
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    setSaving(true);
    setNotice('');
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('No se pudo cerrar la sesión.');
      window.location.replace('/login');
    } catch {
      setNotice('No se pudo cerrar la sesión. Inténtalo de nuevo.');
      setSaving(false);
    }
  }

  if (pathname === '/login' || (!required && (operators === null || pathname === STORE_OPERATOR_PAGE))) return null;
  return <div className={required ? 'grid min-w-0 gap-3' : 'flex min-w-0 flex-wrap items-center gap-2 border-b bg-white px-3 py-2 text-sm print:hidden'}>
    <label className="flex min-w-0 flex-wrap items-center gap-2 font-semibold">
      Personal de Tienda
      <select className="max-w-full rounded-lg border bg-white px-2 py-1.5" value={selected}
        disabled={saving || !operators?.length} onChange={(event) => void choose(event.target.value)}>
        <option value="">Seleccionar persona</option>
        {operators?.map((operator) => <option key={operator.email} value={operator.email}>{operator.displayName}</option>)}
      </select>
    </label>
    {(notice || (required && operators === null)) && <span role="status">{notice || 'Cargando personal de Tienda…'}</span>}
    {loadFailed && <button type="button" disabled={saving} className="w-fit underline" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>Volver a cargar</button>}
    {required && <button type="button" disabled={saving} className="w-fit underline" onClick={() => void logout()}>Cerrar sesión</button>}
    {!notice && required && operators?.length === 0 && <p>Si tu nombre no aparece, Administración puede añadirlo en TIC → Personal de Tienda.</p>}
  </div>;
}
