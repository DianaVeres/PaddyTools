'use client';

import { useRef, useState, type PointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PickupSignatureImage } from '@/components/pickup-signature-image';
import { isPickupSignature, readPickupSignature, MAX_SIGNATURE_POINTS, SIGNATURE_HEIGHT, SIGNATURE_WIDTH, storePickupDate,
  type PickupSignature, type SignaturePoint } from '@/lib/store-pickup';

type StorePickupOrder = { orderNumber: string; customerName: string } & (
  { kind: 'pedido'; orderId: number; completedAt: string } | { kind: 'reserva' | 'incidencia'; id: string }
);

export function StorePickupDialog({ order, onClose, onSaved }: {
  order: StorePickupOrder;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [sameCustomer, setSameCustomer] = useState(false);
  const [recipient, setRecipient] = useState('');
  const [signature, setSignature] = useState<PickupSignature>([]);
  const pointer = useRef<number | null>(null);
  const points = useRef(0);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ content: string; signature: PickupSignature } | null>(null);
  const [error, setError] = useState('');

  function position(event: PointerEvent<SVGSVGElement>): SignaturePoint {
    const box = event.currentTarget.getBoundingClientRect();
    return [
      Math.round(Math.max(0, Math.min(SIGNATURE_WIDTH, (event.clientX - box.left) / box.width * SIGNATURE_WIDTH))),
      Math.round(Math.max(0, Math.min(SIGNATURE_HEIGHT, (event.clientY - box.top) / box.height * SIGNATURE_HEIGHT))),
    ];
  }

  function start(event: PointerEvent<SVGSVGElement>) {
    if (saving || pointer.current !== null || event.button !== 0 || signature.length >= 200 || points.current >= MAX_SIGNATURE_POINTS) return;
    pointer.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = position(event);
    points.current++;
    setSignature((current) => [...current, [point]]);
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    if (pointer.current !== event.pointerId || points.current >= MAX_SIGNATURE_POINTS) return;
    const point = position(event);
    points.current++;
    setSignature((current) => [...current.slice(0, -1), [...current[current.length - 1], point]]);
  }

  function stop(event: PointerEvent<SVGSVGElement>) {
    if (pointer.current === event.pointerId) pointer.current = null;
  }

  const valid = Boolean((sameCustomer ? order.customerName : recipient).trim()) && isPickupSignature(signature);

  async function save() {
    if (!valid || saving) return;
    setSaving(true);
    setError('');
    try {
      const endpoint = order.kind === 'pedido' ? '/api/order-preparation/pickup' : '/api/store-pickups';
      const identity = order.kind === 'pedido' ? { orderId: order.orderId, completedAt: order.completedAt } : { id: order.id };
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...identity, sameCustomer, recipient, signature }),
      });
      const result = await response.json() as { error?: string; receipt?: { content: string; pickup_signature: string } };
      if (!response.ok) throw new Error(result.error || 'No se pudo guardar la recogida.');
      const storedSignature = result.receipt && readPickupSignature(result.receipt.pickup_signature);
      if (!result.receipt || !storedSignature) throw new Error('No se pudo mostrar el justificante. Inténtalo de nuevo.');
      setSaved({ content: result.receipt.content, signature: storedSignature });
      setSaving(false);
      onSaved();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'No se pudo guardar la recogida.');
      setSaving(false);
    }
  }

  if (saved) return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogTitle>Recogida archivada</DialogTitle>
        <DialogDescription>{saved.content}</DialogDescription>
        <PickupSignatureImage signature={saved.signature} className="aspect-[30/11] w-full rounded-lg border bg-white" />
        <Button type="button" className="justify-self-end" onClick={onClose}>Cerrar</Button>
      </DialogContent>
    </Dialog>
  );

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogTitle>Registrar recogida</DialogTitle>
        <DialogDescription>{storePickupDate(new Date())} · {order.kind === 'pedido' ? 'Pedido' : order.kind === 'reserva' ? 'Reserva' : 'Incidencia'} {order.orderNumber} · {order.customerName || 'Cliente sin nombre'}</DialogDescription>
        <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          {order.customerName && <label className="flex items-center gap-2">
            <input type="checkbox" checked={sameCustomer} disabled={saving} onChange={(event) => setSameCustomer(event.target.checked)} />
            Recoge la persona que figura en el pedido
          </label>}
          <label className="grid gap-1">Nombre de quien recoge
            <Input required maxLength={160} value={sameCustomer ? order.customerName : recipient}
              readOnly={sameCustomer} disabled={saving} onChange={(event) => setRecipient(event.target.value)} />
          </label>
          <div className="grid gap-1">
            <span className="font-medium">Firma de quien recoge</span>
            <PickupSignatureImage signature={signature} className="aspect-[30/11] max-h-52 w-full touch-none select-none rounded-lg border bg-white"
              onPointerDown={start} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop} />
            <Button type="button" variant="outline" className="w-fit" disabled={saving || !signature.length}
              onClick={() => { pointer.current = null; points.current = 0; setSignature([]); }}>Borrar firma</Button>
          </div>
          {error && <p role="alert">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={!valid || saving}>{saving ? 'Guardando…' : 'Guardar recogida firmada'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
