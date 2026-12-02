'use client';

import { useEffect, useState, useId, type ReactNode, type Ref } from 'react';
import { Minus, Plus, ScanBarcode, ScanLine } from 'lucide-react';
import { fetchSessionUser } from '@/lib/dashboard-api';
import type { SessionUser } from '@/lib/dashboard-types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function PreparationScanner({ inputRef, value, onChange, onScan, onCamera, disabled }: {
  inputRef: Ref<HTMLInputElement>;
  value: string;
  onChange: (value: string) => void;
  onScan: (value: string) => void;
  onCamera: () => void;
  disabled?: boolean;
}) {
  const id = useId();
  return <form className="preparation-scanner" onSubmit={(event) => {
    event.preventDefault();
    if (!disabled && value.trim()) onScan(value);
  }}>
    <label htmlFor={id}><ScanLine /><span><b>Escanear productos</b>
      <small>Lee cada código con el botón SCAN de la PDA.</small></span></label>
    <Input ref={inputRef} id={id} value={value} onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== 'Tab') return;
        if (!value.trim()) return;
        event.preventDefault();
        if (!disabled) onScan(value);
      }}
      disabled={disabled} placeholder="Código de barras" autoComplete="off" inputMode="numeric" />
    <Button type="submit" disabled={disabled || !value.trim()}>Añadir</Button>
    <Button type="button" variant="outline" className="camera-scan-button" disabled={disabled} onClick={onCamera}>
      <ScanBarcode /> Escanear con cámara
    </Button>
  </form>;
}

export function PreparationProduct({ name, code, size, quantity, prepared, onChange, disabled, actions }: {
  name: string;
  code: string;
  size: string;
  quantity: number;
  prepared: number;
  onChange: (count: number) => void;
  disabled?: boolean;
  actions?: ReactNode;
}) {
  const remaining = quantity - prepared;
  return <article className={remaining === 0 ? 'complete' : 'incomplete'}>
    <div><b>{name}</b><small>{code && code + ' · '}Talla {size || '—'}</small></div>
    <div className="preparation-product-progress">
      <div className="preparation-quantity">
        <span><b>{remaining}</b><small>pendientes</small></span>
        <span><b>{prepared}/{quantity}</b><small>preparadas</small></span>
      </div>
      <div className="manual-preparation-controls" aria-label={'Ajustar unidades preparadas de ' + name}>
        <Button type="button" variant="outline" aria-label={'Restar una unidad de ' + name}
          disabled={disabled || prepared === 0} onClick={() => onChange(prepared - 1)}><Minus /></Button>
        <b>{prepared}</b>
        <Button type="button" variant="outline" aria-label={'Sumar una unidad de ' + name}
          disabled={disabled || remaining === 0} onClick={() => onChange(prepared + 1)}><Plus /></Button>
      </div>
      {actions}
    </div>
  </article>;
}

export function PreparationScanAlert({ title, message, onClose }: {
  title: string;
  message: string;
  onClose: () => void;
}) {
  const id = useId();
  return <div className="preparation-alert" role="alertdialog" aria-modal="true" aria-labelledby={id}>
    <div><ScanLine /><h2 id={id}>{title}</h2><p>{message}</p><Button autoFocus onClick={onClose}>OK</Button></div>
  </div>;
}

const preparationViews = [
  { href: '/preparar-pedidos', permission: 'pedidos', label: 'Pedidos' },
  { href: '/preparar-reservas', permission: 'reservas', label: 'Reservas' },
  { href: '/incidencias/preparar', permission: 'incidencias', label: 'Incidencias' },
] as const;

export function PreparationNavigation({ current }: { current: typeof preparationViews[number]['permission'] }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  useEffect(() => { void fetchSessionUser().then(setUser).catch(() => undefined); }, []);
  const views = preparationViews.filter((view) => user?.permissions.includes(view.permission));
  if (views.length < 2) return null;
  return <nav className="flex flex-wrap gap-2" aria-label="Preparación">
    {views.map((view) => <Button key={view.href} variant={view.permission === current ? 'default' : 'outline'}
      nativeButton={false} render={<a href={view.href} aria-current={view.permission === current ? 'page' : undefined} />}>
      {view.label}
    </Button>)}
  </nav>;
}

export async function registerCatalogPreparationScan<T>(
  endpoint: string,
  barcode: string,
  items: T[],
  matchesProduct: (item: T, product: { article: string; size: string }) => boolean,
  remaining: (item: T) => number,
  mismatch: string,
): Promise<{ item: T } | { title: string; message: string }> {
  try {
    const response = await fetch(endpoint + '?barcode=' + encodeURIComponent(barcode), { cache: 'no-store' });
    const product = await response.json() as { article: string; size: string; error?: string };
    if (!response.ok) throw new Error(product.error || 'No se pudo comprobar la etiqueta.');
    const matches = items.filter((item) => matchesProduct(item, product));
    if (!matches.length) throw new Error(mismatch);
    const pending = matches.filter((item) => remaining(item) > 0);
    if (pending.length > 1)
      return { title: 'CÓDIGO AMBIGUO', message: 'Hay varias líneas para esta prenda. Marca manualmente la que corresponda.' };
    if (!pending.length)
      return { title: 'PRODUCTO YA COMPLETO', message: 'Ya se han preparado todas las unidades de esta prenda.' };
    return { item: pending[0] };
  } catch (error) {
    return { title: 'PRODUCTO ERRONEO', message: error instanceof Error ? error.message : 'No se pudo leer el código.' };
  }
}
