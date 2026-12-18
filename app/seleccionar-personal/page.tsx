/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de seleccionar personal.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { StoreOperatorSelector } from '@/components/store-operator-selector';

/** Renderiza la pantalla principal de seleccionar personal y coordina sus interacciones. */
export default function ChooseStoreOperatorPage() {
  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 p-4">
      <section className="grid w-full max-w-md gap-3 rounded-xl border bg-white p-5" aria-labelledby="store-selection-title">
        <h1 id="store-selection-title" className="text-xl font-semibold">¿Quién está trabajando en Tienda?</h1>
        <p>Selecciona tu nombre para entrar en PaddyTools.</p>
        <StoreOperatorSelector required />
      </section>
    </main>
  );
}
