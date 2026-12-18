/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de fabricación.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextRequest, NextResponse } from 'next/server';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { manufacturingGarments } from '@/db/schema';
import { getSessionUser } from '@/lib/auth';

const text = (value: unknown) =>
  typeof value === 'string' ? value.trim() : '';
const fields = [
  'garment',
  'article',
  'description',
  'mainFabricRef',
  'mainFabricMaker',
  'coord1Ref',
  'coord1Maker',
  'coord2Ref',
  'coord2Maker',
  'observations',
  'markingNotes',
] as const;

async function authorized(request: NextRequest) {
  const user = await getSessionUser(request);
  return user?.permissions.includes('fabricacion') ? user : null;
}

/** Consulta y devuelve datos de fabricación tras validar la solicitud y los permisos. */
export async function GET(request: NextRequest) {
  if (!(await authorized(request)))
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  const rows = await getDb()
    .select()
    .from(manufacturingGarments)
    .orderBy(asc(manufacturingGarments.garment));
  return NextResponse.json({ garments: rows });
}

/** Crea o ejecuta datos de fabricación tras validar la solicitud y los permisos. */
export async function POST(request: NextRequest) {
  const user = await authorized(request);
  if (!user)
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  const body = (await request.json()) as Record<string, unknown>;
  if (!text(body.garment))
    return NextResponse.json(
      { error: 'La prenda es obligatoria.' },
      { status: 400 },
    );
  const now = new Date();
  const values = Object.fromEntries(
    fields.map((field) => [field, text(body[field])]),
  ) as Record<(typeof fields)[number], string>;
  const id = `MFG-${crypto.randomUUID()}`;
  await getDb()
    .insert(manufacturingGarments)
    .values({
      id,
      ...values,
      active: body.active !== false,
      createdBy: user.email,
      createdAt: now,
      updatedAt: now,
    });
  return NextResponse.json({ id }, { status: 201 });
}

/** Actualiza parcialmente datos de fabricación tras validar la solicitud y los permisos. */
export async function PATCH(request: NextRequest) {
  const user = await authorized(request);
  if (!user)
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  const body = (await request.json()) as Record<string, unknown>;
  const id = text(body.id);
  if (!id || !text(body.garment))
    return NextResponse.json(
      { error: 'Faltan el identificador o la prenda.' },
      { status: 400 },
    );
  const values = Object.fromEntries(
    fields.map((field) => [field, text(body[field])]),
  ) as Record<(typeof fields)[number], string>;
  await getDb()
    .update(manufacturingGarments)
    .set({ ...values, active: body.active !== false, updatedAt: new Date() })
    .where(eq(manufacturingGarments.id, id));
  return NextResponse.json({ id });
}
