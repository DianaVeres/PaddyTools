'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { STORE_SESSION_EMAIL, type SessionOperator } from '@/lib/session-operator';

export function StoreOperatorSelector() {
  const pathname = usePathname();
  const [operators, setOperators] = useState<SessionOperator[] | null>(null);
  const [selected, setSelected] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (pathname === '/login') return;
    const controller = new AbortController();
    async function load() {
      const options = { cache: 'no-store' as const, signal: controller.signal };
      const session = await fetch('/api/auth/session', options);
      if (!session.ok) return;
      const { user } = await session.json() as { user: { email: string; operator?: SessionOperator } };
      if (user.email !== STORE_SESSION_EMAIL || controller.signal.aborted) return;
      setSelected(user.operator?.email ?? '');
      setOperators([]);
      const response = await fetch('/api/auth/operator', options);
      if (!response.ok) throw new Error('No se pudo cargar el personal de Tienda.');
      const data = await response.json() as { operators: SessionOperator[]; operator: SessionOperator | null };
      if (controller.signal.aborted) return;
      setOperators(data.operators);
      setSelected(data.operator?.email ?? '');
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setNotice('No se pudo cargar el personal de Tienda.');
    });
    return () => controller.abort();
  }, [pathname]);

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
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'No se pudo cambiar el operador.');
    } finally {
      setSaving(false);
    }
  }

  if (operators === null || pathname === '/login') return null;
  return <div className="flex min-w-0 flex-wrap items-center gap-2 border-b bg-white px-3 py-2 text-sm print:hidden">
    <label className="flex min-w-0 flex-wrap items-center gap-2 font-semibold">
      Personal de Tienda
      <select className="max-w-full rounded-lg border bg-white px-2 py-1.5" value={selected}
        disabled={saving || !operators.length} onChange={(event) => void choose(event.target.value)}>
        <option value="">Seleccionar persona</option>
        {operators.map((operator) => <option key={operator.email} value={operator.email}>{operator.displayName}</option>)}
      </select>
    </label>
    {notice && <span role="status">{notice}</span>}
    {!notice && !selected && <span>Selecciona tu nombre antes de registrar una gestión.</span>}
  </div>;
}
