/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de api / order documents.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextRequest, NextResponse } from 'next/server';
import { env } from 'cloudflare:workers';
import { getSessionUser } from '@/lib/auth';
import { wooFetch, wooIsConfigured, wooRoot } from '@/lib/woocommerce';

const allowedTypes = new Set(['invoice', 'packing-slip', 'return-slip']);
const pdfSignature = new TextEncoder().encode('%PDF-');

async function validatedPdfStream(response: Response) {
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  const reader = response.body.getReader();
  const initialChunks: Uint8Array[] = [];
  let checked = 0;
  try {
    while (checked < pdfSignature.length) {
      const { done, value } = await reader.read();
      if (done) {
        reader.releaseLock();
        return null;
      }
      const count = Math.min(value.length, pdfSignature.length - checked);
      for (let index = 0; index < count; index++) {
        if (value[index] !== pdfSignature[checked + index]) {
          await reader.cancel().catch(() => undefined);
          reader.releaseLock();
          return null;
        }
      }
      checked += count;
      if (value.length) initialChunks.push(value);
    }
  } catch (error) {
    reader.releaseLock();
    throw error;
  }

  let cancelled = false;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of initialChunks) controller.enqueue(chunk);
      initialChunks.length = 0;
    },
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (cancelled) return;
        if (done) {
          reader.releaseLock();
          controller.close();
        } else {
          controller.enqueue(value);
        }
      } catch (error) {
        if (cancelled) return;
        reader.releaseLock();
        controller.error(error);
      }
    },
    async cancel(reason) {
      cancelled = true;
      try { await reader.cancel(reason); }
      finally { reader.releaseLock(); }
    },
  });
}

/** Consulta y devuelve datos de api / order documents tras validar la solicitud y los permisos. */
export async function GET(request: NextRequest) {
  const sessionUser = await getSessionUser(request);
  if (!sessionUser)
    return NextResponse.json(
      { error: 'Debes iniciar sesión.' },
      { status: 401 },
    );

  const config = env as unknown as Record<string, string>;
  const orderId = Number(request.nextUrl.searchParams.get('orderId'));
  const orderNumber = String(
    request.nextUrl.searchParams.get('orderNumber') || '',
  ).trim();
  const type = String(request.nextUrl.searchParams.get('type') || '').trim();
  if (!Number.isInteger(orderId) || orderId <= 0 || !orderNumber)
    return NextResponse.json(
      { error: 'Falta el pedido de WooCommerce.' },
      { status: 400 },
    );
  if (!allowedTypes.has(type))
    return NextResponse.json(
      { error: 'El tipo de documento no es válido.' },
      { status: 400 },
    );
  if (!wooIsConfigured(config))
    return NextResponse.json(
      { error: 'WooCommerce todavía no está configurado.' },
      { status: 503 },
    );

  try {
    const orderResponse = await wooFetch(
      `orders/${orderId}?context=edit&_=${Date.now()}`,
      config,
      {
        headers: { accept: 'application/pdf, application/json' },
      },
    );
    if (!orderResponse.ok)
      throw new Error(`WooCommerce respondió ${orderResponse.status}`);
    const order = (await orderResponse.json()) as {
      number?: string;
      order_key?: string;
    };
    if (String(order.number || '') !== orderNumber)
      return NextResponse.json(
        { error: 'El número no corresponde al pedido.' },
        { status: 409 },
      );

    if (!order.order_key)
      return NextResponse.json(
        { error: 'El pedido no tiene una clave de documento válida.' },
        { status: 502 },
      );
    const params = new URLSearchParams({
      action: 'generate_wpo_wcpdf',
      document_type: type,
      order_ids: String(orderId),
      access_key: order.order_key,
      output: 'pdf',
    });
    const isReturnSlip = type === 'return-slip';
    const documentUrl = isReturnSlip
      ? new URL(`${wooRoot(config)}/generadorpdf/generardevolucion.php`)
      : new URL(`${wooRoot(config)}/wp-admin/admin-ajax.php?${params}`);
    if (isReturnSlip) {
      documentUrl.searchParams.set('order_id', String(orderId));
      documentUrl.searchParams.set('access_key', order.order_key);
    }
    const documentResponse = await fetch(
      documentUrl,
      { redirect: isReturnSlip ? 'manual' : 'follow', cache: 'no-store', headers: { accept: 'application/pdf' } },
    );
    const pdf = await validatedPdfStream(documentResponse);
    if (!pdf)
      return NextResponse.json(
        {
          error:
            isReturnSlip ? 'El generador original de devoluciones no devolvió un PDF. Comprueba que admite la autorización con la clave del pedido.'
              : 'WP Overnight ha rechazado el enlace firmado. Comprueba que el acceso al enlace esté guardado como Completo.',
        },
        { status: 502 },
      );

    return new Response(pdf, {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `${isReturnSlip ? 'inline' : 'attachment'}; filename="${type === 'invoice' ? 'factura' : 'albaran-devolucion'}-${orderNumber}.pdf"`,
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? `No se pudo descargar el documento: ${error.message}`
            : 'No se pudo descargar el documento.',
      },
      { status: 502 },
    );
  }
}
