'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Code2, GitBranch, Play, RefreshCw, Save, Send } from 'lucide-react';
import '../tic.css';

type Hub = { repository: string; branches: string[]; files: string[]; pulls: { number:number; title:string; branch:string; url:string }[]; runs: { id:number; name:string; branch:string; status:string; conclusion:string|null; url:string }[] };

export default function DevelopmentPage() {
  const [hub, setHub] = useState<Hub | null>(null);
  const [branch, setBranch] = useState('codex/cambio-tic');
  const [path, setPath] = useState('');
  const [content, setContent] = useState('');
  const [filter, setFilter] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const files = useMemo(() => (hub?.files || []).filter((item) => item.toLowerCase().includes(filter.toLowerCase())).slice(0, 400), [hub, filter]);

  async function load() {
    setBusy(true); setMessage('');
    const res = await fetch(`/api/tic/github?ref=${encodeURIComponent(branch || 'main')}`);
    const data = (await res.json()) as Hub & { error?: string };
    if (!res.ok) setMessage(data.error || 'No se pudo conectar con GitHub.'); else setHub(data);
    setBusy(false);
  }
  useEffect(() => { void load(); }, []);
  async function openFile(file: string) {
    setBusy(true); setPath(file);
    const ref = hub?.branches.includes(branch) ? branch : 'main';
    const res = await fetch(`/api/tic/github?ref=${encodeURIComponent(ref)}&path=${encodeURIComponent(file)}`);
    const data = (await res.json()) as { content?: string; error?: string };
    if (res.ok) setContent(data.content || ''); else setMessage(data.error || 'No se pudo abrir el archivo.');
    setBusy(false);
  }
  async function act(action: string) {
    setBusy(true); setMessage('');
    const res = await fetch('/api/tic/github', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ action, branch, path, content }) });
    const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    setMessage(res.ok ? action === 'save' ? 'Archivo guardado en la rama segura.' : action === 'run-tests' ? 'Pruebas iniciadas.' : `Pull request borrador creado: ${data.url}` : data.error || 'No se pudo completar la acción.');
    setBusy(false); if (res.ok) await load();
  }
  return <main className="dev-page">
    <header className="dev-header"><div><a href="/tic"><ArrowLeft/> TIC</a><p>DESARROLLO SEGURO</p><h1><Code2/> Centro de desarrollo</h1><span>Rama → pruebas → revisión → confirmación de producción</span></div><button onClick={load} disabled={busy}><RefreshCw className={busy?'spin':''}/> Actualizar</button></header>
    {message && <div className="dev-message">{message}</div>}
    <section className="dev-flow"><div className="active"><GitBranch/>1. Rama segura</div><div><Play/>2. Pruebas</div><div><CheckCircle2/>3. Revisión</div><div><Send/>4. Producción</div></section>
    <section className="dev-toolbar"><label>Rama<input value={branch} onChange={(e)=>setBranch(e.target.value)} placeholder="codex/mi-cambio"/></label><button onClick={()=>act('run-tests')} disabled={busy}><Play/> Ejecutar pruebas</button><button onClick={()=>act('pull-request')} disabled={busy}><Send/> Crear revisión</button></section>
    <section className="dev-workspace"><aside><h2>{hub?.repository || 'Repositorio'}</h2><input value={filter} onChange={(e)=>setFilter(e.target.value)} placeholder="Buscar archivo…"/>{files.map((file)=><button className={file===path?'active':''} key={file} onClick={()=>openFile(file)}>{file}</button>)}</aside><article><div className="dev-editor-head"><div><b>{path || 'Selecciona un archivo'}</b><small>Los cambios nunca se escriben directamente en main.</small></div><button onClick={()=>act('save')} disabled={busy || !path}><Save/> Guardar en rama</button></div><textarea value={content} onChange={(e)=>setContent(e.target.value)} spellCheck={false} placeholder="Selecciona un archivo del repositorio…"/></article></section>
    <section className="dev-status"><div><h2>Pruebas recientes</h2>{hub?.runs.map(run=><a href={run.url} target="_blank" key={run.id}>{run.name} · {run.branch} · {run.conclusion || run.status}</a>)}</div><div><h2>Revisiones abiertas</h2>{hub?.pulls.map(pr=><a href={pr.url} target="_blank" key={pr.number}>#{pr.number} {pr.title} · {pr.branch}</a>)}</div></section>
  </main>;
}
