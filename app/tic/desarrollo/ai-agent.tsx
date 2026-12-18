'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de administración TIC.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

// MAPA: interfaz del agente IA. La llamada segura al modelo está en
// app/api/tic/agent/route.ts; aplicar aquí solo modifica el editor local.

import { useState } from 'react';
import { Bot, CornerDownLeft, FileCode2, ShieldCheck, Sparkles } from 'lucide-react';

type Message = { role: 'user' | 'assistant'; content: string };

/** Expone AiAgent para reutilizar esta responsabilidad de administración TIC en otros módulos. */
export function AiAgent({
  branch,
  path,
  content,
  disabled,
  apply,
}: {
  branch: string;
  path: string;
  content: string;
  disabled: boolean;
  apply: (content: string) => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [prompt, setPrompt] = useState('');
  const [replacement, setReplacement] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: { preventDefault(): void }) {
    event.preventDefault();
    const question = prompt.trim();
    if (!question || working) return;
    const history = messages.slice(-8);
    setMessages((current) => [...current, { role: 'user', content: question }]);
    setPrompt('');
    setReplacement(null);
    setError('');
    setWorking(true);
    try {
      const response = await fetch('/api/tic/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: question,
          history,
          branch,
          path,
          content,
        }),
      });
      const result = (await response.json()) as {
        answer?: string;
        replacement?: string | null;
        error?: string;
      };
      if (!response.ok || !result.answer)
        throw new Error(result.error || 'El agente no pudo responder.');
      setMessages((current) => [
        ...current,
        { role: 'assistant', content: result.answer || '' },
      ]);
      setReplacement(result.replacement || null);
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'Error de conexión.',
      );
    } finally {
      setWorking(false);
    }
  }

  function applyReplacement() {
    if (
      !replacement ||
      !path ||
      !window.confirm(
        '¿Sustituir el contenido del editor por la propuesta del agente? Aún tendrás que guardarlo en la rama y superar las pruebas.',
      )
    )
      return;
    apply(replacement);
    setReplacement(null);
  }

  return (
    <section className="ai-agent" aria-label="Agente de IA">
      <header>
        <div>
          <p>ASISTENTE TÉCNICO</p>
          <h2><Bot /> Agente IA de PaddyTools</h2>
          <span>
            Analiza el archivo abierto y prepara propuestas revisables.
          </span>
        </div>
        <div className="ai-safety">
          <ShieldCheck /> Sin escritura directa en producción
        </div>
      </header>
      <div className="ai-context">
        <GitContext label="Rama" value={branch || 'Sin seleccionar'} />
        <GitContext
          label="Archivo disponible"
          value={path || 'Abre un archivo para darle contexto'}
        />
      </div>
      <div className="ai-chat">
        {!messages.length && (
          <div className="ai-welcome">
            <Sparkles />
            <b>¿Qué quieres cambiar o entender?</b>
            <span>
              Puedo explicar el código, localizar riesgos y preparar el contenido
              completo del archivo abierto.
            </span>
          </div>
        )}
        {messages.map((message, index) => (
          <article className={message.role} key={index}>
            <b>{message.role === 'user' ? 'Tú' : 'Agente IA'}</b>
            <p>{message.content}</p>
          </article>
        ))}
        {working && <article className="assistant"><b>Agente IA</b><p>Analizando…</p></article>}
      </div>
      {error && <p className="ai-error" role="alert">{error}</p>}
      {replacement && (
        <div className="ai-proposal">
          <FileCode2 />
          <span>
            <b>Propuesta de código preparada</b>
            Se aplicará primero al editor; después podrás revisarla y guardarla.
          </span>
          <button type="button" onClick={applyReplacement} disabled={disabled}>
            Aplicar propuesta
          </button>
        </div>
      )}
      <form onSubmit={submit}>
        <textarea
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          maxLength={4000}
          placeholder="Ej.: revisa este archivo y añade validación sin cambiar su comportamiento…"
          disabled={working || disabled}
        />
        <button disabled={working || disabled || !prompt.trim()}>
          <CornerDownLeft /> {working ? 'Pensando…' : 'Enviar'}
        </button>
      </form>
      <small>
        La IA puede equivocarse. Revisa siempre la propuesta, ejecuta las pruebas
        y confirma la revisión antes de publicar.
      </small>
    </section>
  );
}

function GitContext({ label, value }: { label: string; value: string }) {
  return <span><b>{label}</b>{value}</span>;
}
