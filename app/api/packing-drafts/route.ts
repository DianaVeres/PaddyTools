/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de packing lists.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { packingListDrafts } from '@/db/schema';
import { getSessionUser } from '@/lib/auth';
import { packedSchoolReferences, remainingPackingBoxes } from '@/lib/school-packing-drafts';
import { parsePackingBoxes } from '@/lib/packing-references';
import { packingSchoolKey } from '@/lib/school-matching';
import { sessionActor } from '@/lib/session-operator';

type DraftInput = {
  id?: string;
  school?: string;
  shippingDate?: string;
  orderYear?: number;
  orderMonth?: number;
  boxes?: string;
  updatedAt?: string;
};

const normalizedInput = (input: DraftInput) => ({
  school: String(input.school || '').trim().toUpperCase(),
  shippingDate: String(input.shippingDate || '').slice(0, 10),
  orderYear: Number(input.orderYear),
  orderMonth: Number(input.orderMonth),
  boxes: String(input.boxes || '').trim(),
});

/** Consulta y devuelve datos de packing lists tras validar la solicitud y los permisos. */
export async function GET(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user)
    return NextResponse.json({ error: 'Debes iniciar sesión.' }, { status: 401 });
  const drafts = await getDb()
    .select()
    .from(packingListDrafts)
    .orderBy(desc(packingListDrafts.updatedAt));
  const references = drafts.filter((draft) => draft.id.startsWith('PLD-AUTO-'))
    .flatMap((draft) => parsePackingBoxes(draft.boxes).map((item) => item.orderNumber));
  const packed = await packedSchoolReferences(references);
  return NextResponse.json({ drafts: drafts.map((draft) => draft.id.startsWith('PLD-AUTO-')
    ? { ...draft, boxes: remainingPackingBoxes(draft.boxes, packed) } : draft).filter((draft) => draft.boxes) });
}

/** Crea o ejecuta datos de packing lists tras validar la solicitud y los permisos. */
export async function POST(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user)
    return NextResponse.json({ error: 'Debes iniciar sesión.' }, { status: 401 });
  const body = (await request.json()) as DraftInput;
  const input = normalizedInput(body);
  if (
    !input.shippingDate ||
    !input.boxes ||
    !Number.isInteger(input.orderYear) ||
    input.orderYear < 2020 ||
    !Number.isInteger(input.orderMonth) ||
    input.orderMonth < 1 ||
    input.orderMonth > 12
  )
    return NextResponse.json(
      { error: 'Indica fecha, año, mes y alguna referencia antes de guardar.' },
      { status: 400 },
    );

  const id = String(body.id || '').trim() || `PLD-${crypto.randomUUID()}`;
  const version = Date.parse(body.updatedAt || '');
  const now = new Date(id.startsWith('PLD-AUTO-') && Number.isFinite(version) ? Math.max(Date.now(), version + 1) : Date.now());
  if (id.startsWith('PLD-AUTO-')) {
    if (id !== 'PLD-AUTO-' + packingSchoolKey(input.school))
      return NextResponse.json({ error: 'El borrador automático pertenece a un colegio concreto.' }, { status: 409 });
    if (!Number.isFinite(version))
      return NextResponse.json({ error: 'Recupera de nuevo el borrador automático antes de guardar.' }, { status: 409 });
    const [saved] = await getDb().update(packingListDrafts)
      .set({ ...input, updatedAt: now })
      .where(and(eq(packingListDrafts.id, id), eq(packingListDrafts.updatedAt, new Date(version))))
      .returning({ id: packingListDrafts.id });
    if (!saved) return NextResponse.json({ error: 'El borrador ha recibido cambios. Vuelve a recuperarlo antes de guardar.' }, { status: 409 });
    return NextResponse.json({ id, updatedAt: now });
  }
  await getDb()
    .insert(packingListDrafts)
    .values({
      id,
      ...input,
      createdByEmail: sessionActor(user).email,
      createdByName: sessionActor(user).displayName,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: packingListDrafts.id,
      set: {
        ...input,
        createdByEmail: sessionActor(user).email,
        createdByName: sessionActor(user).displayName,
        updatedAt: now,
      },
    });
  return NextResponse.json({ id, updatedAt: now }, { status: body.id ? 200 : 201 });
}

/** Elimina o desactiva datos de packing lists tras validar la solicitud y los permisos. */
export async function DELETE(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user)
    return NextResponse.json({ error: 'Debes iniciar sesión.' }, { status: 401 });
  const id = request.nextUrl.searchParams.get('id')?.trim();
  if (!id)
    return NextResponse.json({ error: 'Falta identificar el borrador.' }, { status: 400 });
  const version = Date.parse(request.nextUrl.searchParams.get('updatedAt') || '');
  if (id.startsWith('PLD-AUTO-') && !Number.isFinite(version))
    return NextResponse.json({ error: 'Recupera de nuevo el borrador antes de descartarlo.' }, { status: 409 });
  const removed = await getDb().delete(packingListDrafts).where(and(
    eq(packingListDrafts.id, id),
    id.startsWith('PLD-AUTO-') ? eq(packingListDrafts.updatedAt, new Date(version)) : undefined,
  )).returning({ id: packingListDrafts.id });
  if (id.startsWith('PLD-AUTO-') && !removed.length)
    return NextResponse.json({ error: 'El borrador tiene cambios más recientes y se ha conservado.' }, { status: 409 });
  return NextResponse.json({ deleted: true, id });
}

