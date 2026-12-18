'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de administración TIC.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

// MAPA TIC: interfaz de usuarios y permisos. Las escrituras se realizan mediante
// app/api/tic/users/route.ts y app/api/tic/store-operators/route.ts.

import Link from 'next/link';

import { StoreOperatorsAdmin } from '@/components/store-operators-admin';

import { SubmitEvent, useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, Clipboard, KeyRound, Plus, RefreshCw, Save, ShieldCheck, UserRoundCheck, UserRoundX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import '../tic.css';

import { PERMISSIONS, type AppPermission as Permission } from '@/lib/module-permissions';
type User = { email: string; displayName: string; active: boolean; permissions: Permission[]; createdAt: number; updatedAt: number };
type UserChange = { user?: User; activationUrl?: string; error?: string };
const usersEndpoint = '/api/tic/users';

async function changeUser(method: 'POST' | 'PATCH', payload: object, failureMessage: string) {
  const response = await fetch(usersEndpoint, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => null) as UserChange | null;
  if (!response.ok || !data?.user) throw new Error(data?.error || failureMessage);
  return { user: data.user, activationUrl: data.activationUrl };
}

/** Renderiza la pantalla principal de administración TIC y coordina sus interacciones. */
export default function TicPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [activationUrl, setActivationUrl] = useState('');
  const [form, setForm] = useState({ displayName: '', email: '', permissions: [] as Permission[] });

  const loadUsers = useCallback(async (signal?: AbortSignal) => {
    if (!signal) { setLoading(true); setError(''); }
    try {
      const response = await fetch(usersEndpoint, { cache: 'no-store', signal });
      if (response.status === 401) return window.location.assign('/login');
      if (response.status === 403) return window.location.assign('/');
      const data = await response.json().catch(() => null) as { users?: User[]; error?: string } | null;
      if (!response.ok || !data?.users) throw new Error(data?.error || 'No se pudieron cargar los usuarios.');
      if (!signal?.aborted) setUsers(data.users);
    } catch (error) {
      if (!signal?.aborted) setError(error instanceof Error ? error.message : 'No se pudieron cargar los usuarios.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadUsers(controller.signal));
    return () => controller.abort();
  }, [loadUsers]);

  function applySavedUser(user: User) {
    setUsers((current) => [...current.filter((item) => item.email !== user.email), user]
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'es', { sensitivity: 'base' })));
  }

  function toggleFormPermission(permission: Permission) {
    setForm((current) => ({ ...current, permissions: current.permissions.includes(permission) ? current.permissions.filter((item) => item !== permission) : [...current.permissions, permission] }));
  }

  async function createUser(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || saving) return;
    setSaving('new');
    setError('');
    setNotice('');
    try {
      const data = await changeUser('POST', form, 'No se pudo crear el usuario.');
      applySavedUser(data.user);
      setActivationUrl(data.activationUrl || '');
      setNotice('Usuario creado. Comparte su enlace de activación.');
      setForm({ displayName: '', email: '', permissions: [] });
    } catch (error) {
      setError(error instanceof Error ? error.message : 'No se pudo crear el usuario.');
    } finally {
      setSaving('');
    }
  }

  function updateLocal(email: string, changes: Partial<User>) {
    setUsers((current) => current.map((user) => user.email === email ? { ...user, ...changes } : user));
  }

  async function saveUser(user: User, options?: { newActivationLink?: boolean }) {
    if (loading || saving) return;
    setSaving(user.email);
    setError('');
    setNotice('');
    try {
      const data = await changeUser('PATCH', { ...user, ...options }, 'No se pudieron guardar los cambios.');
      applySavedUser(data.user);
      if (data.activationUrl) {
        setActivationUrl(data.activationUrl);
        setNotice('Nuevo enlace generado. El anterior ya no es válido.');
      } else {
        setNotice(data.user.active ? 'Permisos guardados.' : 'Usuario dado de baja y sesiones cerradas.');
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'No se pudieron guardar los cambios.');
    } finally {
      setSaving('');
    }
  }

  async function copyLink() {
    await navigator.clipboard.writeText(activationUrl);
    setNotice('Enlace copiado al portapapeles.');
  }

  return <main className="tic-page">
    <header className="tic-header"><div>
      <Link href="/tic"><ArrowLeft /> Volver a TIC</Link>
      <p className="eyebrow">Administración · Acceso restringido</p>
      <h1><ShieldCheck /> Permisos</h1><p>Altas, bajas y permisos de acceso de los usuarios.</p>
    </div><Button variant="outline" onClick={() => void loadUsers()} disabled={loading || Boolean(saving)}><RefreshCw className={loading ? 'spin' : ''} /> Actualizar</Button></header>

    {(error || notice) && <div className={`tic-message ${error ? 'error' : 'success'}`}>{error || notice}</div>}
    {activationUrl && <section className="activation-box"><div><b>Enlace de activación (válido durante 7 días)</b><span>{activationUrl}</span></div><Button onClick={() => void copyLink()}><Clipboard /> Copiar enlace</Button></section>}

    <section className="tic-card new-user"><div className="section-title"><Plus /><div><h2>Dar de alta un usuario</h2><p>La cuenta quedará pendiente hasta que el usuario elija su contraseña.</p></div></div>
      <form onSubmit={createUser}>
        <div className="tic-fields"><label htmlFor="tic-displayName">Nombre completo<Input id="tic-displayName" value={form.displayName} disabled={saving === 'new'} onChange={(e) => setForm({ ...form, displayName: e.target.value })} placeholder="Nombre y apellidos" required /></label><label htmlFor="tic-email">Correo electrónico<Input id="tic-email" type="email" value={form.email} disabled={saving === 'new'} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="usuario@paddy.es" required /></label></div>
        <fieldset disabled={saving === 'new'}><legend>Permisos iniciales</legend><div className="permission-grid">{PERMISSIONS.map(([key, label, description]) => <label className="permission" key={key} aria-label={label} htmlFor={`initial-${key}`}><input id={`initial-${key}`} type="checkbox" checked={form.permissions.includes(key)} onChange={() => toggleFormPermission(key)} /><span><b>{label}</b><small>{description}</small></span></label>)}</div></fieldset>
        <Button type="submit" disabled={loading || Boolean(saving)}><UserRoundCheck /> {saving === 'new' ? 'Creando…' : 'Crear usuario'}</Button>
      </form>
    </section>

    <StoreOperatorsAdmin />

    <section className="users-section"><div className="section-title"><KeyRound /><div><h2>Usuarios</h2><p>{users.length} cuentas registradas</p></div></div>
      {loading && !users.length ? <div className="tic-empty">Cargando usuarios…</div> : <div className="user-list">{users.map((user) => <article className={`tic-card user-card ${user.active ? '' : 'inactive'}`} key={user.email}>
        <div className="user-heading"><div className="user-avatar">{user.displayName.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</div><div><Input className="name-input" value={user.displayName} disabled={loading || saving === user.email} onChange={(e) => updateLocal(user.email, { displayName: e.target.value })} /><p>{user.email}</p></div><span className={`status ${user.active ? 'active' : ''}`}>{user.active ? <><Check /> Activo</> : 'Inactivo'}</span></div>
        <div className="permission-grid compact">{PERMISSIONS.map(([key, label]) => <label className="permission" key={key} aria-label={label} htmlFor={`account-${user.email}-${key}`}><input id={`account-${user.email}-${key}`} type="checkbox" checked={user.permissions.includes(key)} disabled={loading || saving === user.email} onChange={() => updateLocal(user.email, { permissions: user.permissions.includes(key) ? user.permissions.filter((item) => item !== key) : [...user.permissions, key] })} /><span><b>{label}</b></span></label>)}</div>
        <div className="user-actions"><Button variant="outline" onClick={() => void saveUser(user)} disabled={loading || Boolean(saving)}><Save /> Guardar permisos</Button>{!user.active && <Button variant="outline" onClick={() => void saveUser(user, { newActivationLink: true })} disabled={loading || Boolean(saving)}><KeyRound /> Generar enlace</Button>}<Button className={user.active ? 'danger-button' : ''} variant="outline" disabled={user.email === 'administracion@paddy.es' || loading || Boolean(saving)} onClick={() => void saveUser({ ...user, active: !user.active })}>{user.active ? <><UserRoundX /> Dar de baja</> : <><UserRoundCheck /> Reactivar</>}</Button></div>
      </article>)}</div>}
    </section>
  </main>;
}
