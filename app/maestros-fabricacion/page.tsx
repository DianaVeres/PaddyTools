'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de maestros fabricacion.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

import { ChangeEvent, useEffect, useState } from 'react';
import { ArrowLeft, Pencil, Plus, Save } from 'lucide-react';
import './maestros-fabricacion.css';

type Garment = {
  id: string;
  garment: string;
  article: string;
  description: string;
  mainFabricRef: string;
  mainFabricMaker: string;
  coord1Ref: string;
  coord1Maker: string;
  coord2Ref: string;
  coord2Maker: string;
  observations: string;
  markingNotes: string;
  active: boolean;
};
const blank = (): Garment => ({
  id: '',
  garment: '',
  article: '',
  description: '',
  mainFabricRef: '',
  mainFabricMaker: '',
  coord1Ref: '',
  coord1Maker: '',
  coord2Ref: '',
  coord2Maker: '',
  observations: '',
  markingNotes: '',
  active: true,
});
const fields: Array<[keyof Garment, string]> = [
  ['garment', 'PRENDA'],
  ['article', 'ARTÍCULO'],
  ['description', 'DESCRIPCIÓN'],
  ['mainFabricRef', 'TEJIDO PRINCIPAL · REF.'],
  ['mainFabricMaker', 'TEJIDO PRINCIPAL · FAB.'],
  ['coord1Ref', 'COORDINADO 1 · REF.'],
  ['coord1Maker', 'COORDINADO 1 · FAB.'],
  ['coord2Ref', 'COORDINADO 2 · REF.'],
  ['coord2Maker', 'COORDINADO 2 · FAB.'],
  ['observations', 'OBSERVACIONES'],
  ['markingNotes', 'MARCAJE'],
];

/** Renderiza la pantalla principal de maestros fabricacion y coordina sus interacciones. */
export default function ManufacturingMasterPage() {
  const [rows, setRows] = useState<Garment[]>([]);
  const [draft, setDraft] = useState<Garment>(blank);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const r = await fetch('/api/manufacturing-master', { cache: 'no-store' });
    const j = (await r.json()) as { garments?: Garment[]; error?: string };
    if (r.ok) setRows(j.garments || []);
    else setMessage(j.error || 'No se pudo cargar el maestro.');
  };
  useEffect(() => {
    void load();
  }, []);
  const change = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setDraft({
      ...draft,
      [e.target.name]:
        e.target.type === 'checkbox'
          ? (e.target as HTMLInputElement).checked
          : e.target.value,
    });
  const save = async () => {
    setBusy(true);
    setMessage('');
    try {
      const r = await fetch('/api/manufacturing-master', {
        method: draft.id ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const j = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(j.error || 'No se pudo guardar.');
      setDraft(blank());
      setMessage('Prenda guardada correctamente.');
      await load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'No se pudo guardar.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="mm-page">
      <header>
        <a href="/orden-fabricacion">
          <ArrowLeft /> Orden de fabricación
        </a>
        <div>
          <b>MAESTROS DE FABRICACIÓN</b>
          <span>Base de datos propia de PaddyTools</span>
        </div>
      </header>
      <section>
        <div className="mm-title">
          <div>
            <p>PRENDAS Y TEJIDOS</p>
            <h1>{draft.id ? 'Editar prenda' : 'Nueva prenda'}</h1>
          </div>
          <button onClick={() => setDraft(blank())}>
            <Plus /> Nueva
          </button>
        </div>
        {message && <div className="mm-message">{message}</div>}
        <div className="mm-form">
          {fields.map(([name, label]) => (
            <label key={name}>
              <span>{label}</span>
              {name === 'observations' || name === 'markingNotes' ? (
                <textarea
                  name={name}
                  value={String(draft[name])}
                  onChange={change}
                />
              ) : (
                <input
                  name={name}
                  value={String(draft[name])}
                  onChange={change}
                />
              )}
            </label>
          ))}
          <label className="mm-active">
            <input
              type="checkbox"
              name="active"
              checked={draft.active}
              onChange={change}
            />{' '}
            Activa y disponible en órdenes
          </label>
          <button className="mm-save" onClick={save} disabled={busy}>
            <Save /> {busy ? 'Guardando…' : 'Guardar prenda'}
          </button>
        </div>
        <div className="mm-list">
          <h2>Prendas registradas ({rows.length})</h2>
          {rows.map((row) => (
            <article key={row.id}>
              <div>
                <b>{row.garment}</b>
                <span>
                  {row.article || 'Sin artículo'} ·{' '}
                  {row.mainFabricRef || 'Sin tejido principal'}
                </span>
              </div>
              <em>{row.active ? 'ACTIVA' : 'INACTIVA'}</em>
              <button onClick={() => setDraft(row)}>
                <Pencil /> Editar
              </button>
            </article>
          ))}
          {!rows.length && (
            <p>No hay prendas todavía. Crea la primera con el formulario.</p>
          )}
        </div>
      </section>
    </main>
  );
}
