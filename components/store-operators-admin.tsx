'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { SessionOperator } from '@/lib/session-operator';

const endpoint = '/api/tic/store-operators';

export function StoreOperatorsAdmin() {
  const [operators, setOperators] = useState<SessionOperator[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, { cache: 'no-store', signal: controller.signal });
        const data = await response.json() as { operators: SessionOperator[]; error?: string };
        if (!response.ok) throw new Error(data.error);
        setOperators(data.operators);
      } catch (error) {
        if (!controller.signal.aborted) setNotice(error instanceof Error ? error.message : 'No se pudo cargar el personal.');
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  async function create() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: name }),
      });
      const data = await response.json() as { operator: SessionOperator; error?: string };
      if (!response.ok) throw new Error(data.error);
      setOperators((current) => [...current, data.operator].sort((a, b) => a.displayName.localeCompare(b.displayName, 'es')));
      setName('');
      setNotice('Persona añadida al desplegable de Tienda.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'No se pudo dar de alta.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="tic-card new-user">
    <div className="section-title"><div><h2>Personal de Tienda</h2>
      <p>Estos nombres aparecen en el desplegable de la sesión de tienda@paddy.es.</p></div></div>
    <form onSubmit={(event) => { event.preventDefault(); void create(); }}>
      <div className="tic-fields"><label>Nombre completo
        <Input value={name} maxLength={100} required disabled={busy} onChange={(event) => setName(event.target.value)} />
      </label></div>
      <Button type="submit" disabled={busy || !name.trim()}>Añadir persona</Button>
    </form>
    {notice && <p role="status">{notice}</p>}
    {operators.length > 0 && <ul className="list-disc pl-5">
      {operators.map((operator) => <li key={operator.email}>{operator.displayName}</li>)}
    </ul>}
  </section>;
}
