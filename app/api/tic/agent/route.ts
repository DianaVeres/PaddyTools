/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de administración TIC.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
// MAPA TIC: backend seguro del agente IA. Valida Administración, limita el
// contexto y llama a OpenAI. Nunca debe escribir directamente en GitHub.
import { NextRequest, NextResponse } from 'next/server';
import { env } from 'cloudflare:workers';
import { getSessionUser } from '@/lib/auth';
import { isPermissionsAdmin } from '@/lib/module-permissions';

type ChatMessage = { role: 'user' | 'assistant'; content: string };
type OpenAIResponse = {
  error?: { message?: string };
  output?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
};

function secret(name: 'OPENAI_API_KEY' | 'OPENAI_MODEL') {
  return (env as unknown as Record<string, string | undefined>)[name]?.trim();
}

function cleanMessages(value: unknown): ChatMessage[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-8).flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const role = (item as { role?: unknown }).role;
    const content = (item as { content?: unknown }).content;
    if (
      (role !== 'user' && role !== 'assistant') ||
      typeof content !== 'string' ||
      !content.trim()
    )
      return [];
    return [{ role, content: content.trim().slice(0, 6000) }];
  });
}

function outputText(result: OpenAIResponse) {
  return (
    result.output
      ?.flatMap((item) => item.content || [])
      .find((item) => item.type === 'output_text' && item.text)?.text || ''
  );
}

/** Crea o ejecuta datos de administración TIC tras validar la solicitud y los permisos. */
export async function POST(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!isPermissionsAdmin(user?.email))
    return NextResponse.json({ error: 'Acceso restringido.' }, { status: 403 });
  if (
    request.headers.get('origin') !== request.nextUrl.origin ||
    request.headers.get('content-type')?.split(';')[0] !== 'application/json'
  )
    return NextResponse.json({ error: 'Origen no válido.' }, { status: 403 });

  const apiKey = secret('OPENAI_API_KEY');
  if (!apiKey)
    return NextResponse.json(
      {
        error:
          'El agente todavía no tiene configurado OPENAI_API_KEY en Cloudflare.',
      },
      { status: 503 },
    );

  try {
    const body = (await request.json()) as Record<string, unknown>;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    const path = typeof body.path === 'string' ? body.path.trim().slice(0, 300) : '';
    const branch =
      typeof body.branch === 'string' ? body.branch.trim().slice(0, 100) : '';
    const content =
      typeof body.content === 'string' ? body.content.slice(0, 30000) : '';
    if (!prompt || prompt.length > 4000)
      return NextResponse.json(
        { error: 'Escribe una petición de hasta 4.000 caracteres.' },
        { status: 400 },
      );

    const input: ChatMessage[] = [
      ...cleanMessages(body.history),
      {
        role: 'user',
        content:
          prompt +
          '\n\nCONTEXTO CONTROLADO\nRama: ' +
          (branch || 'sin seleccionar') +
          '\nArchivo: ' +
          (path || 'sin seleccionar') +
          '\nContenido actual:\n' +
          (content || '[No hay un archivo abierto]'),
      },
    ];
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: secret('OPENAI_MODEL') || 'gpt-6.2-sol',
        instructions:
          'Eres el agente de desarrollo seguro de PaddyTools. Responde siempre en español. Analiza únicamente el contexto entregado; no afirmes haber leído otros archivos ni ejecutado herramientas. Nunca pidas ni reveles secretos, tokens, contraseñas o datos personales. No autorices escrituras directas en main ni en producción. Si propones cambiar el archivo abierto, devuelve replacement con el contenido COMPLETO del archivo y explica los cambios y pruebas necesarias. Si no hace falta reemplazarlo, replacement debe ser null. Prioriza cambios pequeños, seguros y compatibles con TypeScript estricto.',
        input,
        text: {
          format: {
            type: 'json_schema',
            name: 'tic_agent_reply',
            strict: true,
            schema: {
              type: 'object',
              properties: {
                answer: { type: 'string' },
                replacement: { type: ['string', 'null'] },
              },
              required: ['answer', 'replacement'],
              additionalProperties: false,
            },
          },
        },
      }),
    });
    const result = (await response.json()) as OpenAIResponse;
    if (!response.ok)
      throw new Error(
        result.error?.message || 'OpenAI no pudo completar la petición.',
      );
    const text = outputText(result);
    if (!text) throw new Error('El agente respondió sin contenido.');
    const reply = JSON.parse(text) as {
      answer?: unknown;
      replacement?: unknown;
    };
    if (typeof reply.answer !== 'string')
      throw new Error('La respuesta del agente no tiene el formato esperado.');
    return NextResponse.json({
      answer: reply.answer,
      replacement:
        typeof reply.replacement === 'string' ? reply.replacement : null,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'No se pudo consultar el agente.',
      },
      { status: 400 },
    );
  }
}
