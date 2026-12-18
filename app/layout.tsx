/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de PaddyTools.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import { StoreOperatorSelector } from '@/components/store-operator-selector';
import { KpiTimer } from '@/components/kpis/kpi-timer';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'PaddyTools',
  description: 'Consulta centralizada de pedidos, reservas, prendas especiales, incidencias y tickets.',
};

/** Renderiza la pantalla principal de PaddyTools y coordina sus interacciones. */
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es"><body className={`${geistSans.variable} ${geistMono.variable}`}><StoreOperatorSelector />{children}<KpiTimer /></body></html>;
}
