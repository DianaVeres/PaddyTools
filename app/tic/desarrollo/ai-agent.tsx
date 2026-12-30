'use client';

/**
 * Interfaz del agente de Desarrollo TIC. Aplicar una propuesta carga el editor.
 */
import { useState } from 'react';
import {
  Bot,
  CornerDownLeft,
  FileCode2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { AgentProposal } from '@/lib/tic-agent-repository';

type Message = {
  role: 'user' | 'assistant';
  content: string;
  files?: string[];
  rejected?: string[];
};

export function AiAgent({
  branch,
  path,
  disabled,
  canApply,
  apply,
}: {
  branch: string;
  path: string;
  disabled: boolean;
  canApply: boolean;
  apply: (proposal: AgentProposal) => Promise<boolean>;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [prompt, setPrompt] = useState('');
  const [proposals, setProposals] = useState<AgentProposal[]>([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: { preventDefault(): void }) {
    event.preventDefault();
    const question = prompt.trim();
    if (!question || working || disabled) return;
    if (
      proposals.length &&
      !window.confirm(
        '¿Sustituir las propuestas pendientes por una nueva consulta?',
      )
    )
      return;
    const history = messages
      .slice(-8)
      .map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, { role: 'user', content: question }]);
    setPrompt('');
    setError('');
    setWorking(true);
    try {
      const response = await fetch('/api/tic/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: question, history, branch, path }),
      });
      const result = (await response.json()) as {
        answer?: string;
        branch?: string;
        files?: string[];
        proposals?: AgentProposal[];
        rejected?: string[];
        error?: string;
      };
      if (!response.ok || !result.answer || result.branch !== branch.trim())
        throw new Error(result.error || 'El agente no pudo responder.');
      setMessages((current) => [
        ...current,
        {
          role: 'assistant',
          content: result.answer || '',
          files: result.files,
          rejected: result.rejected,
        },
      ]);
      setProposals(result.proposals || []);
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'Error de conexión.',
      );
      setPrompt(question);
    } finally {
      setWorking(false);
    }
  }

  async function openProposal(proposal: AgentProposal) {
    if (await apply(proposal))
      setProposals((current) =>
        current.filter((item) => item.path !== proposal.path),
      );
  }

  return (
    <section className="ai-agent" aria-label="Agente de IA">
      <header>
        <div>
          <p>ASISTENTE TÉCNICO</p>
          <h2>
            <Bot /> Agente IA de PaddyTools
          </h2>
          <span>
            Busca y lee código de la rama para preparar cambios revisables.
          </span>
        </div>
        <div className="ai-safety">
          <ShieldCheck /> Propuestas para revisar
        </div>
      </header>
      <div className="ai-context">
        <GitContext label="Rama" value={branch || 'Sin seleccionar'} />
        <GitContext label="Archivo abierto" value={path || 'Ninguno'} />
      </div>
      <div
        className="ai-chat"
        role="log"
        aria-label="Conversación con el agente"
      >
        {!messages.length && (
          <div className="ai-welcome">
            <Sparkles />
            <b>¿Qué quieres cambiar o entender?</b>
            <span>Puedes pedirle que localice los archivos que necesita.</span>
          </div>
        )}
        {messages.map((message, index) => (
          <article className={message.role} key={index}>
            <b>{message.role === 'user' ? 'Tú' : 'Agente IA'}</b>
            <p>{message.content}</p>
            {!!message.files?.length && (
              <details>
                <summary>Archivos leídos ({message.files.length})</summary>
                <ul>
                  {message.files.map((file) => (
                    <li key={file}>
                      <code>{file}</code>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {!!message.rejected?.length && (
              <output>
                No se pudo verificar el texto en {message.rejected.join(', ')}.
                Pide al agente que vuelva a leer esos archivos.
              </output>
            )}
          </article>
        ))}
        {working && (
          <article className="assistant">
            <b>Agente IA</b>
            <p>Consultando el repositorio…</p>
          </article>
        )}
      </div>
      {error && (
        <p className="ai-error" role="alert">
          {error}
        </p>
      )}
      {!!proposals.length && (
        <section className="ai-review" aria-label="Cambios propuestos">
          <h3>Cambios propuestos ({proposals.length})</h3>
          {!canApply && (
            <p>
              Guarda o descarta la edición abierta antes de abrir otra
              propuesta.
            </p>
          )}
          {proposals.map((proposal) => (
            <details className="ai-proposal" key={proposal.path}>
              <summary>
                <FileCode2 aria-hidden="true" /> <code>{proposal.path}</code>
              </summary>
              {proposal.edits.map(({ before, after }, index) => (
                <div className="ai-edit" key={index}>
                  <div>
                    <b>Antes</b>
                    <pre>{before}</pre>
                  </div>
                  <div>
                    <b>Propuesta</b>
                    <pre>{after || 'Se elimina este bloque.'}</pre>
                  </div>
                </div>
              ))}
              <button
                type="button"
                onClick={() => void openProposal(proposal)}
                disabled={working || disabled || !canApply}
              >
                Abrir propuesta en el editor
              </button>
            </details>
          ))}
        </section>
      )}
      <form onSubmit={submit}>
        <textarea
          aria-label="Petición para el agente"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          maxLength={4000}
          placeholder="Ej.: busca dónde se asigna el número de orden de fabricación y propón el cambio…"
          disabled={working || disabled}
        />
        <button disabled={working || disabled || !prompt.trim()}>
          <CornerDownLeft /> {working ? 'Pensando…' : 'Enviar'}
        </button>
      </form>
      <small>
        Revisa cada archivo, guárdalo en tu rama y ejecuta las pruebas antes de
        publicar.
      </small>
    </section>
  );
}

function GitContext({ label, value }: { label: string; value: string }) {
  return (
    <span>
      <b>{label}</b>
      {value}
    </span>
  );
}
