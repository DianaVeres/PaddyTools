'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de packing lists.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

// Pantalla completa de PackingList. Se ejecuta en el navegador porque utiliza
// estado de React, impresión, portapapeles, voz y llamadas a las APIs.
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserQRCodeReader, type IScannerControls } from '@zxing/browser';
import {
  Archive,
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  Clock3,
  ChevronRight,
  Copy,
  FileSpreadsheet,
  FileText,
  Folder,
  LoaderCircle,
  MessageCircle,
  Mic,
  PackageCheck,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Save,
  Send,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  foldSchoolText as fold,
  matchesSchoolCandidates,
  sameSchool,
  sameSchoolFolder,
  schoolFolderName,
} from '@/lib/school-matching';
import {
  appendScannedPackingReference,
  deduplicatePackingBoxText,
  mergePackingDictation,
  normalizePackingScannerInput,
  packingListType,
  packingReferenceFromQr,
  parsePackingBoxes,
} from '@/lib/packing-references';
import {
  archiveStartDate,
  displayDate,
  monthName,
  packingRecordsByWeek as recordsByWeek,
  today,
  type PackingRecordSummary as RecordSummary,
} from '@/lib/packing-dates';
import {
  buildPackingWorkbook,
  packingWorkbookFileName,
} from '@/lib/packing-export';
import { readJsonResponse as readResponseJson } from '@/lib/http-response';
import {
  beginAutomaticWork,
  cancelAutomaticWork,
  completeAutomaticWork,
  readAutomaticWork,
} from '@/lib/kpi-auto-timer';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import './packing.css';

// ---------------------------------------------------------------------------
// MODELOS DE DATOS
// Definen la forma de pedidos, PackingLists, actividad y reconocimiento de voz.
// ---------------------------------------------------------------------------
type Order = {
  orderNumber: string;
  customerName: string;
  orderType?: string;
  orderDate: string;
  phone: string;
  box: string;
  schoolMismatch: boolean;
};
type PackingList = RecordSummary & { orders: Array<Order & { id: string }> };
type Activity = {
  id: string;
  action: 'creado' | 'modificado' | 'eliminado';
  entityId: string;
  description: string;
  createdAt: string;
};
type PackingDraft = {
  id: string;
  school: string;
  shippingDate: string;
  orderYear: number;
  orderMonth: number;
  boxes: string;
  createdByName: string;
  updatedAt: string;
};
type View =
  | 'create'
  | 'records'
  | 'folder'
  | 'detail'
  | 'messages'
  | 'activity';
type SpeechResultEvent = {
  results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }>;
};
type SpeechRecognitionInstance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

async function mapWithConcurrency<Input, Output>(
  items: Input[],
  limit: number,
  task: (item: Input, index: number) => Promise<Output>,
) {
  const results = new Array<Output>(items.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await task(items[index], index);
    }
  }
  const workerCount = Math.min(Math.max(1, limit), items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

function isAppleMobileDevice() {
  const navigatorWithPlatform = navigator as Navigator & {
    platform?: string;
    maxTouchPoints?: number;
  };
  return (
    /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
    (navigatorWithPlatform.platform === 'MacIntel' &&
      (navigatorWithPlatform.maxTouchPoints || 0) > 1)
  );
}

function isStandaloneWebApp() {
  const standaloneNavigator = navigator as Navigator & {
    standalone?: boolean;
  };
  return (
    standaloneNavigator.standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches
  );
}

// Componente principal: controla las vistas, el formulario, las consultas a
// WooCommerce/Monday/Incidencias, el archivo y la impresión.
/** Renderiza la pantalla principal de packing lists y coordina sus interacciones. */
export default function Home() {
  const now = new Date();
  // Estado de navegación y formulario de creación.
  const [view, setView] = useState<View>('create');
  const [school, setSchool] = useState('');
  const [shippingDate, setShippingDate] = useState(today());
  const [orderYear, setOrderYear] = useState(now.getFullYear());
  const [orderMonth, setOrderMonth] = useState(now.getMonth() + 1);
  const [boxes, setBoxes] = useState('CAJA 1: ');
  const [listening, setListening] = useState(false);
  const speechRef = useRef<SpeechRecognitionInstance | null>(null);
  const boxesRef = useRef<HTMLTextAreaElement | null>(null);
  const boxesValueRef = useRef(boxes);
  const scannerVideoRef = useRef<HTMLVideoElement | null>(null);
  const scannerControlsRef = useRef<IScannerControls | null>(null);
  const scanHandledRef = useRef(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerMessage, setScannerMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [records, setRecords] = useState<RecordSummary[]>([]);
  const [archiveFrom, setArchiveFrom] = useState(archiveStartDate);
  const [archiveTo, setArchiveTo] = useState(today);
  const [selectedSchool, setSelectedSchool] = useState('');
  const [selected, setSelected] = useState<PackingList | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<PackingList | null>(null);
  const [manualLookupIds, setManualLookupIds] = useState<Set<string>>(
    new Set(),
  );
  const [schoolOptions, setSchoolOptions] = useState<string[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [packingTimerStarted, setPackingTimerStarted] = useState('');
  const [standalonePrintMode, setStandalonePrintMode] = useState(false);
  const [drafts, setDrafts] = useState<PackingDraft[]>([]);
  const [draftSelectionId, setDraftSelectionId] = useState('');
  const [activeDraftId, setActiveDraftId] = useState('');
  const [editingDraftBoxes, setEditingDraftBoxes] = useState(false);
  const [reviewed, setReviewed] = useState<string[]>([]);
  const [reviewCode, setReviewCode] = useState('');
  const [reviewFeedback, setReviewFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const reviewInput = useRef<HTMLInputElement>(null);
  const [activeDraftVersion, setActiveDraftVersion] = useState('');

  useEffect(() => {
    const timer = readAutomaticWork('packing-list-create');
    if (timer) setPackingTimerStarted(timer.startedIso);
  }, []);

  async function loadDrafts() {
    try {
      const response = await fetch('/api/packing-drafts', {
        cache: 'no-store',
      });
      const data = await readResponseJson<{
        drafts?: PackingDraft[];
        error?: string;
      }>(response);
      if (!response.ok)
        throw new Error(data.error || 'No se pudieron cargar los borradores.');
      setDrafts(data.drafts || []);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar los borradores.',
      );
    }
  }

  useEffect(() => {
    void loadDrafts();
  }, []);

  async function saveDraft() {
    setLoading(true);
    setMessage('');
    try {
      const response = await fetch('/api/packing-drafts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: activeDraftId || undefined,
          updatedAt: activeDraftVersion || undefined,
          school,
          shippingDate,
          orderYear,
          orderMonth,
          boxes,
        }),
      });
      const data = await readResponseJson<{ id?: string; updatedAt?: string; error?: string }>(
        response,
      );
      if (!response.ok || !data.id)
        throw new Error(data.error || 'No se pudo guardar el borrador.');
      setActiveDraftId(data.id);
      setActiveDraftVersion(data.updatedAt || '');
      setDraftSelectionId(data.id);
      await loadDrafts();
      setMessage(
        'Borrador guardado. Podrás recuperarlo desde cualquier dispositivo.',
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo guardar el borrador.',
      );
    } finally {
      setLoading(false);
    }
  }

  function recoverDraft() {
    const draft = drafts.find((item) => item.id === draftSelectionId);
    if (!draft) {
      setMessage('Selecciona el borrador que quieres recuperar.');
      return;
    }
    selectPackingSchool(draft.school);
    setShippingDate(draft.shippingDate);
    setOrderYear(draft.orderYear);
    setOrderMonth(draft.orderMonth);
    setBoxes(draft.boxes);
    setActiveDraftId(draft.id);
    setEditingDraftBoxes(false);
    setReviewed([]);
    setReviewCode('');
    setReviewFeedback(null);
    requestAnimationFrame(() => reviewInput.current?.focus());
    setActiveDraftVersion(draft.updatedAt);
    setMessage(
      `Borrador de ${draft.school || 'PackingList sin colegio'} recuperado.`,
    );
  }

  async function deleteDraft(id: string, showMessage = true) {
    if (!id) return;
    const updatedAt = activeDraftId === id ? activeDraftVersion : drafts.find((item) => item.id === id)?.updatedAt || '';
    const response = await fetch(
      `/api/packing-drafts?${new URLSearchParams({ id, updatedAt })}`,
      { method: 'DELETE' },
    );
    const data = await readResponseJson<{ error?: string }>(response);
    if (!response.ok)
      throw new Error(data.error || 'No se pudo eliminar el borrador.');
    if (activeDraftId === id) setActiveDraftId('');
    if (draftSelectionId === id) setDraftSelectionId('');
    await loadDrafts();
    if (showMessage) setMessage('Borrador descartado.');
  }

  function selectPackingSchool(nextSchool: string) {
    setSchool(nextSchool);
    if (!nextSchool) {
      cancelAutomaticWork('packing-list-create');
      setPackingTimerStarted('');
      return;
    }
    const expectedContext = `Colegio: ${nextSchool}`;
    const existing = readAutomaticWork('packing-list-create');
    if (existing && existing.context !== expectedContext)
      cancelAutomaticWork('packing-list-create');
    const timer = beginAutomaticWork(
      'packing-list-create',
      'packing',
      expectedContext,
    );
    setPackingTimerStarted(timer.startedIso);
  }

  // Agrupa en una carpeta todas las variantes que representan el mismo colegio.
  const schools = useMemo(() => {
    const grouped: Array<{ names: string[]; items: RecordSummary[] }> = [];
    for (const row of records) {
      const group = grouped.find(({ names }) =>
        names.some((name) => sameSchoolFolder(name, row.school)),
      );
      if (group) {
        group.names.push(row.school);
        group.items.push(row);
      } else {
        grouped.push({ names: [row.school], items: [row] });
      }
    }
    return grouped
      .map(({ names, items }) => [schoolFolderName(names), items] as const)
      .sort(([a], [b]) => a.localeCompare(b, 'es'));
  }, [records]);

  useEffect(() => () => speechRef.current?.stop(), []);
  useEffect(() => {
    boxesValueRef.current = boxes;
  }, [boxes]);

  function reviewPackingReference(value: string) {
    const reference = packingReferenceFromQr(value);
    if (!reference || !parsePackingBoxes(boxesValueRef.current).some((item) => item.orderNumber === reference)) {
      setReviewFeedback({ text: reference ? `${reference} no figura en el borrador.` : 'El código leído no es una referencia de PackingList.', error: true });
      return false;
    }
    setReviewed((current) => current.includes(reference) ? current : [...current, reference]);
    setReviewFeedback({ text: `${reference} comprobado.`, error: false });
    return true;
  }

  function reviewFromReader() {
    if (!reviewCode.trim()) return;
    reviewPackingReference(reviewCode);
    setReviewCode('');
    reviewInput.current?.focus();
  }

  function closeQrScanner() {
    scannerControlsRef.current?.stop();
    scannerControlsRef.current = null;
    setScannerOpen(false);
  }

  useEffect(() => {
    if (!scannerOpen || !scannerVideoRef.current) return;
    let cancelled = false;
    scanHandledRef.current = false;
    setScannerMessage('Apunta la cámara al QR de la etiqueta.');
    const reader = new BrowserQRCodeReader();
    void reader
      .decodeFromConstraints(
        {
          audio: false,
          video: { facingMode: { ideal: 'environment' } },
        },
        scannerVideoRef.current,
        (result) => {
          if (!result || cancelled || scanHandledRef.current) return;
          const scannedValue = result.getText();
          if (activeDraftId) {
            scanHandledRef.current = true;
            reviewPackingReference(scannedValue);
            closeQrScanner();
            requestAnimationFrame(() => reviewInput.current?.focus());
            return;
          }
          const added = appendScannedPackingReference(
            boxesValueRef.current,
            scannedValue,
          );
          if (added.error) {
            setScannerMessage(added.error);
            return;
          }
          scanHandledRef.current = true;
          boxesValueRef.current = added.text;
          setBoxes(added.text);
          setMessage(`${added.reference} añadido a la caja activa.`);
          if ('vibrate' in navigator) navigator.vibrate(120);
          scannerControlsRef.current?.stop();
          scannerControlsRef.current = null;
          setScannerOpen(false);
          requestAnimationFrame(() => boxesRef.current?.focus());
        },
      )
      .then((controls) => {
        if (cancelled) controls.stop();
        else scannerControlsRef.current = controls;
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setScannerMessage(
          error instanceof Error &&
            /permission|allowed|denied/i.test(error.message)
            ? 'No hay permiso para usar la cámara. Actívalo en los ajustes del navegador.'
            : 'No se pudo abrir la cámara. Comprueba que ninguna otra aplicación la esté usando.',
        );
      });
    return () => {
      cancelled = true;
      scannerControlsRef.current?.stop();
      scannerControlsRef.current = null;
    };
  }, [scannerOpen, activeDraftId]);

  // Activa o detiene el reconocimiento de voz y añade lo reconocido al campo.
  function toggleDictation() {
    if (listening) {
      speechRef.current?.stop();
      return;
    }
    if (isAppleMobileDevice()) {
      const field = boxesRef.current;
      field?.focus();
      field?.setSelectionRange(field.value.length, field.value.length);
      field?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setMessage(
        'Campo preparado para dictar. En el teclado del iPhone pulsa el micrófono, di los códigos y después pulsa “OK”.',
      );
      return;
    }
    const speechWindow = window as typeof window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Recognition =
      speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      boxesRef.current?.focus();
      setMessage(
        'En este iPhone el navegador no permite iniciar el micrófono desde la web. He activado el campo: pulsa el micrófono del teclado del iPhone y dicta los códigos.',
      );
      return;
    }
    const recognition = new Recognition();
    speechRef.current = recognition;
    recognition.lang = 'es-ES';
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((result) => result[0]?.transcript || '')
        .join(' ');
      const merged = mergePackingDictation(boxes, transcript);
      if (!merged.count) {
        setMessage(
          `No reconocí ningún código en: “${transcript}”. Vuelve a intentarlo diciendo PA, reserva o incidencia antes del número.`,
        );
        return;
      }
      setBoxes(merged.text);
      setMessage(
        `${merged.count} código${merged.count === 1 ? '' : 's'} añadido${merged.count === 1 ? '' : 's'} por voz. Revísalos antes de generar.`,
      );
    };
    recognition.onerror = (event) => {
      const messages: Record<string, string> = {
        'not-allowed':
          'Necesito permiso para usar el micrófono. Revisa el permiso del navegador.',
        'service-not-allowed':
          'El servicio de dictado está desactivado en este dispositivo.',
        'audio-capture': 'No se ha encontrado un micrófono disponible.',
        'no-speech':
          'No he oído ningún código. Pulsa Dictar códigos y vuelve a intentarlo.',
        network:
          'El servicio de voz no ha respondido. Revisa la conexión e inténtalo de nuevo.',
      };
      setMessage(
        messages[event.error] ||
          'No se pudo reconocer el dictado. Inténtalo de nuevo.',
      );
    };
    recognition.onend = () => {
      setListening(false);
      speechRef.current = null;
    };
    setMessage(
      'Escuchando… Di, por ejemplo: caja uno, PA cuatro seis nueve cero cuatro.',
    );
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(false);
      speechRef.current = null;
      boxesRef.current?.focus();
      setMessage(
        'No se pudo abrir el micrófono. Pulsa el micrófono del teclado del móvil y dicta directamente en el campo.',
      );
    }
  }

  function printSelectedPackingList() {
    if (isAppleMobileDevice() && isStandaloneWebApp()) {
      setStandalonePrintMode(true);
      setMessage('');
      return;
    }

    if (!isAppleMobileDevice()) {
      window.print();
      return;
    }

    const sheet = document.querySelector<HTMLElement>('.print-packing-sheet');
    if (!sheet) {
      setMessage('No se ha podido preparar el PackingList para imprimir.');
      return;
    }

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      setMessage(
        'Safari ha bloqueado la vista de impresión. Permite las ventanas emergentes para PaddyTools y vuelve a pulsar Imprimir.',
      );
      return;
    }

    const styles = Array.from(
      document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>(
        'link[rel="stylesheet"], style',
      ),
    )
      .map((node) => node.outerHTML)
      .join('\n');
    printWindow.document.open();
    printWindow.document.write(`<!doctype html>
      <html lang="es">
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
          <base href="${window.location.origin}/">
          <title>PackingList Paddy</title>
          ${styles}
          <style>
            body { margin: 0; padding: 12px; background: #f3f6f9; }
            .iphone-print-toolbar { position: sticky; top: 0; z-index: 5; display: grid; gap: 8px; padding: 10px 0 14px; background: #f3f6f9; }
            .iphone-print-toolbar button { min-height: 48px; border: 0; border-radius: 10px; background: #173f68; color: #fff; font: 700 16px Arial, sans-serif; }
            .iphone-print-toolbar small { color: #526579; font: 13px/1.4 Arial, sans-serif; }
            .print-packing-sheet { max-width: 100%; margin: 0 auto; background: #fff; }
            @media print {
              body { padding: 0; background: #fff; }
              .iphone-print-toolbar { display: none !important; }
            }
          </style>
        </head>
        <body>
          <div class="iphone-print-toolbar">
            <button id="iphone-print-button" type="button">Imprimir / guardar PDF</button>
            <small>En el menú del iPhone puedes elegir una impresora AirPrint o guardar y compartir el documento como PDF.</small>
          </div>
          ${sheet.outerHTML}
        </body>
      </html>`);
    printWindow.document.close();
    const printButton = printWindow.document.getElementById(
      'iphone-print-button',
    );
    printButton?.addEventListener('click', () => {
      printWindow.focus();
      printWindow.print();
    });
    printWindow.opener = null;
  }

  // Recupera el archivo compartido de PackingLists.
  async function loadRecords(from = archiveFrom, to = archiveTo) {
    setLoading(true);
    setMessage('');
    try {
      const query = new URLSearchParams({ from, to });
      const response = await fetch(`/api/packing-lists?${query}`, {
        cache: 'no-store',
      });
      const data = await readResponseJson<
        RecordSummary[] & {
          error?: string;
        }
      >(response);
      if (!response.ok)
        throw new Error(data.error || 'No se pudieron cargar los registros.');
      setRecords(Array.isArray(data) ? data : []);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar los registros.',
      );
    } finally {
      setLoading(false);
    }
  }
  // Abre la vista de carpetas y fuerza una lectura actualizada del archivo.
  async function openRecords() {
    setView('records');
    setSelectedSchool('');
    setSelected(null);
    await loadRecords();
  }
  // Abre la pantalla desde la que se preparan los mensajes para clientes.
  async function openMessages() {
    setView('messages');
    setSelected(null);
    await loadRecords();
  }
  // Carga el historial de creación, modificación y eliminación.
  async function openActivity() {
    setView('activity');
    setSelected(null);
    setLoading(true);
    setMessage('');
    try {
      const response = await fetch('/api/activity', { cache: 'no-store' });
      const data = await readResponseJson<Activity[] & { error?: string }>(
        response,
      );
      if (!response.ok)
        throw new Error(data.error || 'No se pudo cargar la actividad.');
      setActivity(Array.isArray(data) ? data : []);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo cargar la actividad.',
      );
    } finally {
      setLoading(false);
    }
  }
  // Revisa en segundo plano únicamente los PA guardados como discrepancia.
  // La revisión no bloquea la apertura del PackingList desde el registro.
  async function refreshStoredSchoolMismatches(data: PackingList) {
    const pendingIndexes = data.orders
      .map((order, index) => ({ order, index }))
      .filter(
        ({ order }) =>
          order.schoolMismatch && /^PA/i.test(order.orderNumber.trim()),
      );
    if (!pendingIndexes.length) return;

    const refreshedOrders = [...data.orders];
    for (let start = 0; start < pendingIndexes.length; start += 4) {
      const batch = pendingIndexes.slice(start, start + 4);
      const results = await Promise.all(
        batch.map(async ({ order, index }) => {
          try {
            const lookup = await fetch(
              `/api/search?number=${encodeURIComponent(order.orderNumber)}`,
              { cache: 'no-store' },
            );
            const result = await readResponseJson<{
              schoolCandidates?: string[];
            }>(lookup);
            if (!lookup.ok) return { index, order };
            return {
              index,
              order: {
                ...order,
                schoolMismatch: !matchesSchoolCandidates(
                  data.school,
                  result.schoolCandidates || [],
                  schoolOptions,
                ),
              },
            };
          } catch {
            return { index, order };
          }
        }),
      );
      for (const result of results)
        refreshedOrders[result.index] = result.order;
    }

    setSelected((current) =>
      current?.id === data.id
        ? { ...current, orders: refreshedOrders }
        : current,
    );
  }

  // Abre un PackingList inmediatamente con los datos guardados.
  async function openPackingList(id: string, editAfter = false) {
    setLoading(true);
    setMessage('');
    try {
      const response = await fetch(
        `/api/packing-lists?id=${encodeURIComponent(id)}`,
        { cache: 'no-store' },
      );
      const data = await readResponseJson<PackingList & { error?: string }>(
        response,
      );
      if (!response.ok)
        throw new Error(data.error || 'No se pudo abrir el PackingList.');
      setSelected(data);
      setDraft(structuredClone(data));
      setEditing(editAfter);
      setView('detail');
      if (!editAfter) void refreshStoredSchoolMismatches(data);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo abrir el PackingList.',
      );
    } finally {
      setLoading(false);
    }
  }
  // Valida de nuevo todos los colegios antes de preparar mensajes de recogida.
  async function openPackingMessages(id: string) {
    setLoading(true);
    setMessage('');
    try {
      const response = await fetch(
        `/api/packing-lists?id=${encodeURIComponent(id)}`,
        { cache: 'no-store' },
      );
      const data = await readResponseJson<PackingList & { error?: string }>(
        response,
      );
      if (!response.ok)
        throw new Error(data.error || 'No se pudieron preparar los mensajes.');
      // Los pedidos online PA no necesitan aviso desde esta pantalla. Se
      // conservan en el Packing List, pero se excluyen de la generación de
      // mensajes. IPA, R, RPA y el resto de referencias sí continúan.
      const messageOrders = data.orders.filter(
        (order) => !/^PA\d+/i.test(order.orderNumber.trim()),
      );
      const omittedPa = data.orders.length - messageOrders.length;
      const checkedOrders: PackingList['orders'] = [];
      for (let start = 0; start < messageOrders.length; start += 4) {
        const batch = await Promise.all(
          messageOrders.slice(start, start + 4).map(async (order) => {
            let matchesSchool = false;
            try {
              if (/^PA/i.test(order.orderNumber)) {
                const lookup = await fetch(
                  `/api/search?number=${encodeURIComponent(order.orderNumber)}`,
                  { cache: 'no-store' },
                );
                const result = await readResponseJson<{
                  schoolCandidates?: string[];
                }>(lookup);
                matchesSchool =
                  lookup.ok &&
                  matchesSchoolCandidates(
                    data.school,
                    result.schoolCandidates || [],
                    schoolOptions,
                  );
              } else if (/^I/i.test(order.orderNumber)) {
                const lookup = await fetch(
                  `/api/incidents?number=${encodeURIComponent(order.orderNumber)}`,
                  { cache: 'no-store' },
                );
                const result = await readResponseJson<{
                  found?: boolean;
                  incident?: { school?: string; shipmentSchool?: string; pickupSchoolName?: string };
                }>(lookup);
                const incidentSchool =
                  result.incident?.shipmentSchool ||
                  result.incident?.school ||
                  result.incident?.pickupSchoolName ||
                  '';
                matchesSchool =
                  lookup.ok &&
                  Boolean(result.found) &&
                  sameSchool(data.school, incidentSchool);
              } else {
                const lookup = await fetch(
                  `/api/monday?number=${encodeURIComponent(order.orderNumber)}`,
                  { cache: 'no-store' },
                );
                const result = await readResponseJson<{
                  found?: boolean;
                  records?: Array<{ school?: string }>;
                }>(lookup);
                matchesSchool =
                  lookup.ok &&
                  Boolean(result.found) &&
                  (result.records || []).some((record) =>
                    sameSchool(data.school, record.school || ''),
                  );
              }
            } catch {
              matchesSchool = false;
            }
            return { ...order, schoolMismatch: !matchesSchool };
          }),
        );
        checkedOrders.push(...batch);
      }
      setSelected({ ...data, orders: checkedOrders });
      setMessage(
        omittedPa
          ? `${omittedPa} pedido${omittedPa === 1 ? '' : 's'} PA omitido${omittedPa === 1 ? '' : 's'}: no se generan mensajes para referencias PA.`
          : '',
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'No se pudieron preparar los mensajes.',
      );
    } finally {
      setLoading(false);
    }
  }
  // Traduce el prefijo de una referencia a Pedido, Reserva o Incidencia.
  const referenceType = (number: string) => {
    const reference = number.trim().toUpperCase();
    if (reference.startsWith('I')) return 'Incidencia';
    if (reference.startsWith('R')) return 'Reserva';
    return 'Pedido';
  };
  // Construye el aviso estándar de recogida para cada cliente.
  const customerMessage = (order: Order, list: PackingList) => {
    const type = referenceType(order.orderNumber);
    return `Hola ${order.customerName}. IMPORTANTE: su ${type} ${order.orderNumber} YA ESTÁ EN EL COLEGIO ${list.school}. YA PUEDE IR AL COLEGIO A RECOGERLO. Gracias, un saludo.`;
  };
  // Crea y descarga una hoja compatible con Excel.
  const downloadExcel = (list: PackingList) => {
    const workbook = buildPackingWorkbook(list);
    const blob = new Blob(['\ufeff', workbook], {
      type: 'application/vnd.ms-excel;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = packingWorkbookFileName(list);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  // Guarda los cambios manuales de un PackingList existente.
  async function savePackingList() {
    if (!draft) return;
    if (!draft.orders.length) {
      setMessage('Añade al menos un pedido antes de guardar.');
      return;
    }
    if (
      draft.orders.some(
        (order) => !order.orderNumber.trim() || !order.customerName.trim(),
      )
    ) {
      setMessage(
        'Completa el número y el nombre de todos los pedidos añadidos.',
      );
      return;
    }
    setLoading(true);
    setMessage('');
    try {
      const response = await fetch(
        `/api/packing-lists?id=${encodeURIComponent(draft.id)}`,
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(draft),
        },
      );
      const data = await readResponseJson<{ id?: string; error?: string }>(
        response,
      );
      if (!response.ok) throw new Error(data.error || 'No se pudo guardar.');
      await openPackingList(draft.id);
      setMessage('Cambios guardados correctamente.');
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'No se pudieron guardar los cambios.',
      );
    } finally {
      setLoading(false);
    }
  }

  // Elimina el PackingList y sus pedidos asociados en el archivo compartido.
  async function deletePackingList(id: string) {
    setLoading(true);
    setMessage('');
    try {
      const response = await fetch(
        `/api/packing-lists?id=${encodeURIComponent(id)}`,
        { method: 'DELETE' },
      );
      const data = await readResponseJson<{
        deleted?: boolean;
        error?: string;
      }>(response);
      if (!response.ok) throw new Error(data.error || 'No se pudo eliminar.');
      setSelected(null);
      setDraft(null);
      setEditing(false);
      setView(selectedSchool ? 'folder' : 'records');
      await loadRecords();
      setMessage('PackingList eliminado.');
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo eliminar el PackingList.',
      );
    } finally {
      setLoading(false);
    }
  }

  // Consulta una referencia en su origen y devuelve los datos normalizados que
  // utiliza cualquier PackingList, tanto al crearlo como al editarlo.
  async function lookupPackingOrder(
    orderNumber: string,
    box: string,
    packingSchool: string,
  ): Promise<Order> {
    const reference = orderNumber.trim().toUpperCase();
    if (!reference) throw new Error('Introduce un número de pedido.');

    if (/^PA/i.test(reference)) {
      const response = await fetch(
        `/api/search?number=${encodeURIComponent(reference)}&summary=1`,
        { cache: 'no-store' },
      );
      const data = await readResponseJson<{
        number?: string;
        dateCreated?: string;
        customer?: { name?: string; phone?: string; address?: string };
        schoolCandidates?: string[];
        error?: string;
      }>(response);
      if (!response.ok)
        throw new Error(`${reference}: ${data.error || 'no encontrado'}`);
      return {
        orderNumber: data.number ?? reference,
        customerName: data.customer?.name ?? '',
        orderDate: (data.dateCreated ?? '').slice(0, 10),
        phone: data.customer?.phone ?? '',
        box,
        schoolMismatch: !matchesSchoolCandidates(
          packingSchool,
          data.schoolCandidates || [],
          schoolOptions,
        ),
      };
    }

    if (/^I/i.test(reference)) {
      const response = await fetch(
        `/api/incidents?number=${encodeURIComponent(reference)}`,
        { cache: 'no-store' },
      );
      const data = await readResponseJson<{
        found?: boolean;
        incident?: {
          customerName?: string;
          customerPhone?: string;
          incidentDate?: string;
          school?: string;
          shipmentSchool?: string;
          pickupSchoolName?: string;
        };
        error?: string;
      }>(response);
      if (!response.ok || !data.found || !data.incident)
        throw new Error(
          `${reference}: ${data.error || 'incidencia no encontrada'}`,
        );
      const incidentSchool =
        data.incident.shipmentSchool || data.incident.school || data.incident.pickupSchoolName || '';
      return {
        orderNumber: reference,
        customerName: data.incident.customerName ?? '',
        orderDate: (data.incident.incidentDate ?? '').slice(0, 10),
        phone: data.incident.customerPhone ?? '',
        box,
        schoolMismatch: !sameSchool(packingSchool, incidentSchool),
      };
    }

    const response = await fetch(
      `/api/monday?number=${encodeURIComponent(reference)}`,
      { cache: 'no-store' },
    );
    const data = await readResponseJson<{
      found?: boolean;
      records?: Array<{
        customer?: string;
        phone?: string;
        date?: string;
        school?: string;
      }>;
      error?: string;
    }>(response);
    const reservation = data.records?.[0];
    if (!response.ok || !data.found || !reservation)
      throw new Error(`${reference}: ${data.error || 'reserva no encontrada'}`);
    return {
      orderNumber: reference,
      customerName: reservation.customer ?? '',
      orderDate: (reservation.date ?? '').slice(0, 10),
      phone: reservation.phone ?? '',
      box,
      schoolMismatch: !sameSchool(packingSchool, reservation.school ?? ''),
    };
  }

  // Al escribir una referencia nueva durante la edición, completa nombre,
  // fecha, teléfono y comprobación de colegio desde el origen correspondiente.
  async function completeManualOrder(rowId: string) {
    const currentDraft = draft;
    const currentOrder = currentDraft?.orders.find(
      (order) => order.id === rowId,
    );
    if (!currentDraft || !currentOrder?.orderNumber.trim()) return;
    const storedOrder = selected?.orders.find((order) => order.id === rowId);
    const referenceChanged =
      currentOrder.orderNumber.trim().toUpperCase() !==
      storedOrder?.orderNumber.trim().toUpperCase();
    if (storedOrder && !referenceChanged) return;
    setManualLookupIds((current) => new Set(current).add(rowId));
    setMessage('');
    try {
      const found = await lookupPackingOrder(
        currentOrder.orderNumber,
        currentOrder.box,
        currentDraft.school,
      );
      setDraft((latest) => {
        if (!latest) return latest;
        return {
          ...latest,
          orders: latest.orders.map((order) =>
            order.id === rowId
              ? { ...order, ...found, id: order.id, box: order.box }
              : order,
          ),
        };
      });
      setMessage(`${found.orderNumber}: datos cargados automáticamente.`);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar los datos del pedido.',
      );
    } finally {
      setManualLookupIds((current) => {
        const next = new Set(current);
        next.delete(rowId);
        return next;
      });
    }
  }

  // Flujo principal: analiza cajas, consulta cada origen, valida el colegio y
  // archiva el PackingList generado.
  async function generate(event: FormEvent) {
    event.preventDefault();
    setMessage('');
    const requested = parsePackingBoxes(boxes);
    if (!school.trim() || !shippingDate || !requested.length) {
      setMessage(
        'Indica el colegio, la fecha y al menos un pedido, incidencia o reserva dentro de una caja.',
      );
      return;
    }
    const duplicates = requested.filter(
      (item, index) =>
        requested.findIndex(
          (other) => other.orderNumber === item.orderNumber,
        ) !== index,
    );
    if (duplicates.length) {
      setMessage(
        `Hay pedidos repetidos: ${[...new Set(duplicates.map((item) => item.orderNumber))].join(', ')}.`,
      );
      return;
    }
    setLoading(true);
    try {
      const found = (await mapWithConcurrency(requested, 6, (item) =>
        lookupPackingOrder(item.orderNumber, item.box, school),
      )) as Array<{
        orderNumber: string;
        customerName: string;
        orderDate: string;
        phone: string;
        box: string;
        schoolMismatch: boolean;
      }>;
      const response = await fetch('/api/packing-lists', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          school,
          shippingDate,
          orderYear,
          orderMonth,
          orders: found,
        }),
      });
      const saved = await readResponseJson<{ id?: string; error?: string }>(
        response,
      );
      if (!response.ok || !saved.id)
        throw new Error(saved.error || 'No se pudo guardar.');
      await openPackingList(saved.id);
      let draftWarning = '';
      if (activeDraftId) {
        try {
          await deleteDraft(activeDraftId, false);
        } catch {
          draftWarning = ' El borrador no pudo eliminarse automáticamente.';
        }
      }
      setMessage(
        `PackingList generado y archivado automáticamente.${draftWarning}`,
      );
      try {
        await completeAutomaticWork('packing-list-create', {
          orders: found.length,
          packingLists: 1,
          notes: `PackingList ${saved.id}`,
        });
        setPackingTimerStarted('');
      } catch {
        setMessage(
          'PackingList generado correctamente, pero no se pudo registrar automáticamente su tiempo.',
        );
      }
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo generar el PackingList.',
      );
    } finally {
      setLoading(false);
    }
  }

  // Registra una herramienta de solo lectura para abrir los registros desde la
  // integración del navegador, cuando esa función está disponible.
  useEffect(() => {
    const context = (
      document as Document & {
        modelContext?: {
          registerTool: (
            tool: unknown,
            options?: { signal?: AbortSignal },
          ) => void | Promise<void>;
        };
      }
    ).modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    void Promise.resolve(
      context.registerTool(
        {
          name: 'abrir_registros_packinglist',
          title: 'Abrir registros de PackingList',
          description: 'Abre el archivo de PackingLists agrupado por colegio.',
          inputSchema: {
            type: 'object',
            properties: {},
            additionalProperties: false,
          },
          annotations: { readOnlyHint: true },
          async execute() {
            await openRecords();
            return { vista: 'registros' };
          },
        },
        { signal: lifecycle.signal },
      ),
    ).catch(() => undefined);
    return () => lifecycle.abort();
  }, []);
  // Carga las opciones de colegio una sola vez al abrir esta pantalla.
  useEffect(() => {
    void fetch('/api/schools', { cache: 'no-store' })
      .then((response) => readResponseJson<unknown>(response))
      .then((data: unknown) => {
        if (Array.isArray(data))
          setSchoolOptions(
            data.filter((item): item is string => typeof item === 'string'),
          );
      })
      .catch(() => undefined);
  }, []);

  // INTERFAZ: cada bloque se muestra únicamente en la vista correspondiente.
  return (
    <main
      className={`app-shell${standalonePrintMode ? ' standalone-print-mode' : ''}`}
    >
      <header className="app-header">
        <button
          className="brand"
          onClick={() => {
            setView('create');
            setSelected(null);
          }}
        >
          <span className="brand-box">
            <PackageCheck />
          </span>
          <span>
            <b>Paddy Packing List</b>
            <small>Envíos a colegios</small>
          </span>
        </button>
        <div id="kpi-timer-slot" className="kpi-timer-slot" />
        <div className="header-actions">
          <Button variant="outline" onClick={() => window.location.assign('/')}>
            <ArrowLeft /> PADDYTOOLS
          </Button>
          <Button
            className="activity-button"
            onClick={() => void openActivity()}
          >
            <Clock3 /> ACTIVIDAD
          </Button>
          <Button
            className="messages-button"
            onClick={() => void openMessages()}
          >
            <MessageCircle /> MENSAJES
          </Button>
          <Button className="records-button" onClick={() => void openRecords()}>
            <Archive /> REGISTROS
          </Button>
          {view !== 'create' && (
            <Button
              variant="outline"
              onClick={() => {
                setView('create');
                setSelected(null);
              }}
            >
              <ArrowLeft /> Nuevo PackingList
            </Button>
          )}
        </div>
      </header>
      {/* Formulario de creación de un nuevo PackingList. */}
      {view === 'create' && (
        <section className="page create-page">
          <div className="page-title">
            <span className="title-icon">
              <FileText />
            </span>
            <div>
              <p>NUEVO ENVÍO</p>
              <h1>Generar packing list</h1>
              <span>
                Pedidos PA, reservas R e incidencias I se consultan en su origen
                y el resultado se archiva automáticamente.
              </span>
            </div>
          </div>
          <form className="packing-form" onSubmit={generate}>
            <div className="draft-tools">
              <label>
                <span>Continuar un PackingList pendiente</span>
                <select
                  value={draftSelectionId}
                  onChange={(event) => setDraftSelectionId(event.target.value)}
                >
                  <option value="">Selecciona un borrador guardado</option>
                  {drafts.map((draft) => (
                    <option key={draft.id} value={draft.id}>
                      {draft.school || 'Sin colegio'} · {draft.id.startsWith('PLD-AUTO-') ? 'Automático' : draft.createdByName} ·{' '}
                      {new Date(draft.updatedAt).toLocaleString('es-ES', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </option>
                  ))}
                </select>
              </label>
              <Button type="button" variant="outline" disabled={loading} onClick={() => void loadDrafts()}>
                Actualizar borradores
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={recoverDraft}
                disabled={!draftSelectionId || loading}
              >
                <Archive /> Recuperar borrador
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => void saveDraft()}
                disabled={loading}
              >
                <Save />{' '}
                {activeDraftId ? 'Actualizar borrador' : 'Guardar borrador'}
              </Button>
              {activeDraftId && (
                <Button
                  type="button"
                  variant="outline"
                  className="discard-draft"
                  onClick={() => {
                    if (
                      window.confirm('¿Descartar este borrador de PackingList?')
                    )
                      void deleteDraft(activeDraftId);
                  }}
                  disabled={loading}
                >
                  <Trash2 /> Descartar
                </Button>
              )}
            </div>
            <div className="form-grid">
              <label>
                <span>Colegio</span>
                <select
                  value={school}
                  onChange={(e) => selectPackingSchool(e.target.value)}
                  autoFocus
                  required
                >
                  <option value="">Selecciona un colegio</option>
                  {schoolOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                {packingTimerStarted && (
                  <small className="automatic-timer-note">
                    Medición automática activa desde{' '}
                    {new Date(packingTimerStarted).toLocaleTimeString('es-ES', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </small>
                )}
              </label>
              <label>
                <span>Fecha de envío</span>
                <Input
                  type="date"
                  value={shippingDate}
                  onChange={(e) => setShippingDate(e.target.value)}
                />
              </label>
              <label>
                <span>Año de los pedidos</span>
                <Input
                  type="number"
                  min="2020"
                  max="2100"
                  value={orderYear}
                  onChange={(e) => setOrderYear(Number(e.target.value))}
                />
              </label>
              <label>
                <span>Mes de los pedidos</span>
                <select
                  value={orderMonth}
                  onChange={(e) => setOrderMonth(Number(e.target.value))}
                >
                  {Array.from({ length: 12 }, (_, index) => (
                    <option key={index + 1} value={index + 1}>
                      {monthName(index + 1)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="boxes-field">
              <span>Cajas y referencias</span>
              <small>
                Admite pedidos PA, reservas R e incidencias I. Una caja por
                línea.
              </small>
              <div className="voice-tools">
                <Button
                  type="button"
                  variant={listening ? 'default' : 'outline'}
                  className={
                    listening ? 'voice-button listening' : 'voice-button'
                  }
                  onClick={toggleDictation}
                  aria-pressed={listening}
                >
                  <Mic /> {listening ? 'Detener dictado' : 'Dictar códigos'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="qr-button"
                  onClick={() => setScannerOpen(true)}
                >
                  <QrCode /> Escanear QR
                </Button>
                <small>Ejemplo: “Caja uno, PA 46904, reserva 1234”.</small>
              </div>
              {activeDraftId && <Button type="button" variant="outline" className="mb-2 w-fit" onClick={() => {
                setEditingDraftBoxes(!editingDraftBoxes);
                requestAnimationFrame(() => (editingDraftBoxes ? reviewInput : boxesRef).current?.focus());
              }}>{editingDraftBoxes ? 'Volver al repaso' : 'Editar cajas y referencias'}</Button>}
              {activeDraftId && !editingDraftBoxes ? (
                <div className="min-h-36 whitespace-pre-wrap break-words rounded-lg border bg-white p-3 font-mono text-sm">
                  {boxes.split('\n').map((line, index) => {
                    const separator = line.indexOf(':') + 1;
                    return <div key={index}>
                      {line.slice(0, separator)}
                      {line.slice(separator).split(/(,)/).map((part, partIndex) => {
                        const reference = packingReferenceFromQr(part);
                        return reference && reviewed.includes(reference)
                          ? <span key={partIndex} className="font-bold text-green-700" aria-label={reference + ', comprobado'}>{part}</span>
                          : <span key={partIndex}>{part}</span>;
                      })}
                    </div>;
                  })}
                </div>
              ) : <Textarea
                ref={boxesRef}
                rows={9}
                value={boxes}
                onChange={(e) => {
                  const scannerGrouped = normalizePackingScannerInput(
                    e.target.value,
                  );
                  const result = deduplicatePackingBoxText(scannerGrouped);
                  boxesValueRef.current = result.text;
                  setBoxes(result.text);
                  if (result.duplicates.length) {
                    setMessage(
                      `${result.duplicates.join(', ')} ya está incluido en el PackingList y no se ha añadido otra vez.`,
                    );
                  }
                }}
                placeholder={
                  'CAJA 1: PA46904, R1234, IN5678\nCAJA 2 RESERVAS: R46884, R46883'
                }
              />}
            </label>
            {activeDraftId && <section className="grid gap-2 rounded-lg border p-3" aria-label="Comprobar referencias del borrador">
              <label className="grid gap-1">
                <strong>Comprobar referencias del borrador</strong>
                <Input ref={reviewInput} value={reviewCode} autoComplete="off" placeholder="Escanea con la PDA o escribe el código"
                  onChange={(event) => setReviewCode(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') { event.preventDefault(); reviewFromReader(); }
                  }} />
              </label>
              <Button type="button" variant="outline" className="w-fit" disabled={!reviewCode.trim()} onClick={reviewFromReader}>Comprobar código</Button>
              {reviewFeedback && <p role="status" className={reviewFeedback.error ? 'text-red-700' : 'text-green-700'}>{reviewFeedback.text}</p>}
            </section>}
            <div className="example">
              <b>Ejemplo</b>
              <code>CAJA 1: PA46904, R1234, IN5678</code>
              <code>CAJA 2 RESERVAS: R46884, R46883</code>
            </div>
            {message && <p className="message error">{message}</p>}
            <Button
              className="generate-button"
              type="submit"
              disabled={loading}
            >
              {loading ? <LoaderCircle className="spin" /> : <PackageCheck />}
              {loading ? 'Consultando referencias…' : 'Generar packing list'}
            </Button>
          </form>
        </section>
      )}
      {/* Historial compartido de cambios realizados. */}
      {view === 'activity' && (
        <section className="page records-page">
          <div className="records-heading">
            <div>
              <p>HISTORIAL COMPARTIDO</p>
              <h1>Actividad</h1>
              <span>
                Registro común de altas, modificaciones y eliminaciones.
              </span>
            </div>
          </div>
          {message && <p className="message error">{message}</p>}
          {loading ? (
            <div className="loading">
              <LoaderCircle className="spin" /> Cargando actividad…
            </div>
          ) : (
            <div className="activity-list">
              {activity.map((item) => (
                <article
                  className={`activity-row activity-${item.action}`}
                  key={item.id}
                >
                  <span className="activity-icon">
                    <Clock3 />
                  </span>
                  <span>
                    <b>{item.action.toUpperCase()}</b>
                    <p>{item.description}</p>
                    <small>
                      {new Date(item.createdAt).toLocaleString('es-ES')}
                    </small>
                  </span>
                </article>
              ))}
            </div>
          )}
          {!loading && activity.length === 0 && (
            <div className="empty">
              <Clock3 />
              <h2>Todavía no hay actividad</h2>
              <p>Los próximos cambios quedarán registrados aquí.</p>
            </div>
          )}
        </section>
      )}
      {/* Archivo de registros agrupado en carpetas por colegio. */}
      {view === 'records' && (
        <section className="page records-page">
          <div className="records-heading">
            <div>
              <p>ARCHIVO COMPARTIDO</p>
              <h1>Registros</h1>
              <span>
                Selecciona un colegio para ver sus PackingLists ordenados por
                fecha.
              </span>
            </div>
            <div className="records-tools">
              <div className="record-date-filter">
                <label>
                  <span>Desde</span>
                  <Input
                    type="date"
                    value={archiveFrom}
                    onChange={(e) => setArchiveFrom(e.target.value)}
                  />
                </label>
                <label>
                  <span>Hasta</span>
                  <Input
                    type="date"
                    value={archiveTo}
                    onChange={(e) => setArchiveTo(e.target.value)}
                  />
                </label>
                <Button
                  type="button"
                  onClick={() => void loadRecords()}
                  disabled={
                    loading ||
                    !archiveFrom ||
                    !archiveTo ||
                    archiveFrom > archiveTo
                  }
                >
                  <CalendarDays /> Aplicar fechas
                </Button>
              </div>
              <div className="record-search">
                <Search />
                <Input
                  placeholder="Buscar colegio"
                  value={selectedSchool}
                  onChange={(e) => setSelectedSchool(e.target.value)}
                />
              </div>
            </div>
          </div>
          {message && <p className="message error">{message}</p>}
          {loading ? (
            <div className="loading">
              <LoaderCircle className="spin" /> Cargando registros…
            </div>
          ) : (
            <div className="folder-grid">
              {schools
                .filter(([name]) => fold(name).includes(fold(selectedSchool)))
                .map(([name, items]) => (
                  <button
                    className="folder-card"
                    key={name}
                    onClick={() => {
                      setSelectedSchool(name);
                      setView('folder');
                    }}
                  >
                    <Folder />
                    <span>
                      <b>{name}</b>
                      <small>
                        {items.length}{' '}
                        {items.length === 1 ? 'PackingList' : 'PackingLists'}
                      </small>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
            </div>
          )}
          {!loading && schools.length === 0 && (
            <div className="empty">
              <Archive />
              <h2>Todavía no hay registros</h2>
              <p>El primer PackingList aparecerá aquí automáticamente.</p>
            </div>
          )}
        </section>
      )}
      {/* PackingLists que contiene la carpeta del colegio seleccionado. */}
      {view === 'folder' && (
        <section className="page records-page">
          <button
            className="back-link"
            onClick={() => {
              setSelectedSchool('');
              setView('records');
            }}
          >
            <ArrowLeft /> Todos los colegios
          </button>
          <div className="school-title">
            <Folder />
            <div>
              <p>COLEGIO</p>
              <h1>{selectedSchool}</h1>
            </div>
          </div>
          {message && <p className="message success">{message}</p>}
          <div className="weekly-records">
            {recordsByWeek(
              records.filter((item) =>
                sameSchoolFolder(item.school, selectedSchool),
              ),
            ).map((week) => (
              <section className="week-group" key={week.start}>
                <div className="week-heading">
                  <CalendarDays />
                  <b>{week.label}</b>
                  <span>
                    {week.rows.length}{' '}
                    {week.rows.length === 1 ? 'PackingList' : 'PackingLists'}
                  </span>
                </div>
                <div className="record-list">
                  {week.rows.map((item) => (
                    <div key={item.id} className="record-row-wrap">
                      <button
                        className="record-row"
                        onClick={() => void openPackingList(item.id)}
                      >
                        <span className="date-badge">
                          <CalendarDays />
                        </span>
                        <span>
                          <b>
                            PACKINGLIST_{item.school.replace(/\s+/g, '_')}_
                            {item.shippingDate.split('-').reverse().join('-')}
                          </b>
                          <small>
                            {displayDate(item.shippingDate)} · Pedidos de{' '}
                            {monthName(item.orderMonth)} {item.orderYear}
                          </small>
                        </span>
                        <ChevronRight />
                      </button>
                      <div className="record-actions">
                        <Button
                          variant="outline"
                          onClick={() => void openPackingList(item.id, true)}
                        >
                          <Pencil /> Editar
                        </Button>
                        <DeleteButton
                          onDelete={() => void deletePackingList(item.id)}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </section>
      )}
      {/* Preparación y envío de mensajes individuales a los clientes. */}
      {view === 'messages' && (
        <section className="page messages-page">
          <div className="records-heading">
            <div>
              <p>AVISOS A CLIENTES</p>
              <h1>Mensajes</h1>
              <span>
                Selecciona un PackingList y envía el aviso de entrega a cada
                cliente.
              </span>
            </div>
            {!selected && (
              <div className="record-date-filter">
                <label>
                  <span>Desde</span>
                  <Input
                    type="date"
                    value={archiveFrom}
                    onChange={(e) => setArchiveFrom(e.target.value)}
                  />
                </label>
                <label>
                  <span>Hasta</span>
                  <Input
                    type="date"
                    value={archiveTo}
                    onChange={(e) => setArchiveTo(e.target.value)}
                  />
                </label>
                <Button
                  type="button"
                  onClick={() => void loadRecords()}
                  disabled={
                    loading ||
                    !archiveFrom ||
                    !archiveTo ||
                    archiveFrom > archiveTo
                  }
                >
                  <CalendarDays /> Aplicar fechas
                </Button>
              </div>
            )}
          </div>
          {message && <p className="message success">{message}</p>}
          {loading ? (
            <div className="loading">
              <LoaderCircle className="spin" /> Preparando mensajes…
            </div>
          ) : !selected ? (
            <div className="record-list">
              {records.map((item) => (
                <button
                  key={item.id}
                  className="record-row"
                  onClick={() => void openPackingMessages(item.id)}
                >
                  <span className="date-badge">
                    <MessageCircle />
                  </span>
                  <span>
                    <b>{item.school}</b>
                    <small>{displayDate(item.shippingDate)}</small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
            </div>
          ) : (
            <>
              <button className="back-link" onClick={() => setSelected(null)}>
                <ArrowLeft /> Elegir otro PackingList
              </button>
              <div className="messages-title">
                <div>
                  <p>PACKINGLIST</p>
                  <h2>{selected.school}</h2>
                  <span>
                    {displayDate(selected.shippingDate)} ·{' '}
                    {selected.orders.length} mensajes
                  </span>
                </div>
              </div>
              {selected.orders.some((order) => order.schoolMismatch) && (
                <div className="school-safety-alert" role="alert">
                  <AlertTriangle />
                  <div>
                    <b>
                      ATENCIÓN: hay pedidos que no coinciden con{' '}
                      {selected.school}
                    </b>
                    <p>
                      No envíes sus mensajes hasta corregir el PackingList.
                      Revisa:{' '}
                      {selected.orders
                        .filter((order) => order.schoolMismatch)
                        .map((order) => order.orderNumber)
                        .join(', ')}
                      .
                    </p>
                  </div>
                </div>
              )}
              <div className="customer-messages">
                {selected.orders.map((order) => {
                  const text = customerMessage(order, selected);
                  const phone = order.phone
                    .replace(/\D/g, '')
                    .replace(/^00/, '');
                  return (
                    <article
                      className={`customer-message${order.schoolMismatch ? ' school-message-mismatch' : ''}`}
                      key={order.id}
                    >
                      <div>
                        <b>{order.customerName}</b>
                        <small>
                          {order.orderNumber} · {order.phone || 'Sin teléfono'}
                        </small>
                        {order.schoolMismatch ? (
                          <p className="school-message-warning">
                            NO ENVIAR: el pedido {order.orderNumber} no coincide
                            con el colegio {selected.school}.
                          </p>
                        ) : (
                          <p>{text}</p>
                        )}
                      </div>
                      {!order.schoolMismatch && (
                        <div className="message-actions">
                          <Button
                            variant="outline"
                            onClick={() => {
                              void navigator.clipboard.writeText(text);
                              setMessage(
                                `Mensaje de ${order.customerName} copiado.`,
                              );
                            }}
                          >
                            <Copy /> Copiar
                          </Button>
                          {phone && (
                            <a
                              className="whatsapp-button"
                              href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <Send /> WhatsApp
                            </a>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}
      {/* Detalle, edición, descarga e impresión del PackingList seleccionado. */}
      {view === 'detail' && selected && (
        <section className="page detail-page">
          {standalonePrintMode && !editing && (
            <div className="standalone-print-toolbar no-print">
              <Button onClick={() => window.print()}>
                <Printer /> Abrir impresión del iPhone
              </Button>
              <Button
                variant="outline"
                onClick={() => setStandalonePrintMode(false)}
              >
                <ArrowLeft /> Volver al PackingList
              </Button>
              <small>
                Pulsa “Abrir impresión del iPhone” y elige tu impresora AirPrint
                o guarda el documento como PDF.
              </small>
            </div>
          )}
          <div className="detail-actions no-print">
            <button
              className="back-link"
              onClick={() => {
                setSelectedSchool(selected.school);
                setView('folder');
                setEditing(false);
                setStandalonePrintMode(false);
              }}
            >
              <ArrowLeft /> {selected.school}
            </button>
            <div className="detail-buttons">
              {editing ? (
                <>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setDraft(structuredClone(selected));
                      setEditing(false);
                    }}
                  >
                    Cancelar
                  </Button>
                  <Button
                    onClick={() => void savePackingList()}
                    disabled={loading}
                  >
                    <Save /> Guardar cambios
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setDraft(structuredClone(selected));
                      setEditing(true);
                    }}
                  >
                    <Pencil /> Editar
                  </Button>
                  <DeleteButton
                    onDelete={() => void deletePackingList(selected.id)}
                  />
                  <Button
                    variant="outline"
                    onClick={() => downloadExcel(selected)}
                  >
                    <FileSpreadsheet /> Descargar Excel
                  </Button>
                  <Button onClick={printSelectedPackingList}>
                    <Printer /> Imprimir / guardar PDF
                  </Button>
                </>
              )}
            </div>
          </div>
          {message && (
            <p className="message success no-print">
              <PackageCheck /> {message}
              <button onClick={() => setMessage('')}>
                <X />
              </button>
            </p>
          )}
          {editing && draft ? (
            <article className="packing-sheet edit-sheet">
              <h1>EDITAR PACKINGLIST</h1>
              <div className="edit-meta">
                <label>
                  <span>Colegio</span>
                  <select
                    value={draft.school}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        school: e.target.value.toUpperCase(),
                      })
                    }
                  >
                    {!schoolOptions.includes(draft.school) && (
                      <option value={draft.school}>{draft.school}</option>
                    )}
                    {schoolOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Fecha de envío</span>
                  <Input
                    type="date"
                    value={draft.shippingDate}
                    onChange={(e) =>
                      setDraft({ ...draft, shippingDate: e.target.value })
                    }
                  />
                </label>
                <label>
                  <span>Año</span>
                  <Input
                    type="number"
                    value={draft.orderYear}
                    onChange={(e) =>
                      setDraft({ ...draft, orderYear: Number(e.target.value) })
                    }
                  />
                </label>
                <label>
                  <span>Mes</span>
                  <select
                    value={draft.orderMonth}
                    onChange={(e) =>
                      setDraft({ ...draft, orderMonth: Number(e.target.value) })
                    }
                  >
                    {Array.from({ length: 12 }, (_, index) => (
                      <option key={index + 1} value={index + 1}>
                        {monthName(index + 1)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="edit-order-actions">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      orders: [
                        ...draft.orders,
                        {
                          id: crypto.randomUUID(),
                          orderNumber: '',
                          customerName: '',
                          orderDate: '',
                          phone: '',
                          box: '',
                          schoolMismatch: false,
                        },
                      ],
                    })
                  }
                >
                  <Plus /> Añadir pedido manualmente
                </Button>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Nº PEDIDO</th>
                      <th>NOMBRE</th>
                      <th>FECHA PEDIDO</th>
                      <th>TELÉFONO</th>
                      <th>CAJA</th>
                      <th>QUITAR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draft.orders.map((order, index) => (
                      <tr key={order.id}>
                        <td>
                          <Input
                            value={order.orderNumber}
                            aria-busy={manualLookupIds.has(order.id)}
                            placeholder={
                              manualLookupIds.has(order.id)
                                ? 'Buscando…'
                                : 'PA, R o I'
                            }
                            onChange={(e) => {
                              const orders = [...draft.orders];
                              orders[index] = {
                                ...order,
                                orderNumber: e.target.value.toUpperCase(),
                              };
                              setDraft({ ...draft, orders });
                            }}
                            onBlur={() => void completeManualOrder(order.id)}
                            onKeyDown={(event) => {
                              if (event.key !== 'Enter') return;
                              event.preventDefault();
                              event.currentTarget.blur();
                            }}
                          />
                        </td>
                        <td>
                          <Input
                            value={order.customerName}
                            onChange={(e) => {
                              const orders = [...draft.orders];
                              orders[index] = {
                                ...order,
                                customerName: e.target.value,
                              };
                              setDraft({ ...draft, orders });
                            }}
                          />
                        </td>
                        <td>
                          <Input
                            type="date"
                            value={order.orderDate}
                            onChange={(e) => {
                              const orders = [...draft.orders];
                              orders[index] = {
                                ...order,
                                orderDate: e.target.value,
                              };
                              setDraft({ ...draft, orders });
                            }}
                          />
                        </td>
                        <td>
                          <Input
                            value={order.phone}
                            onChange={(e) => {
                              const orders = [...draft.orders];
                              orders[index] = {
                                ...order,
                                phone: e.target.value,
                              };
                              setDraft({ ...draft, orders });
                            }}
                          />
                        </td>
                        <td>
                          <Input
                            value={order.box}
                            onChange={(e) => {
                              const orders = [...draft.orders];
                              orders[index] = {
                                ...order,
                                box: e.target.value.toUpperCase(),
                              };
                              setDraft({ ...draft, orders });
                            }}
                          />
                        </td>
                        <td>
                          <Button
                            type="button"
                            variant="outline"
                            className="remove-order-button"
                            aria-label={`Quitar ${order.orderNumber || 'fila nueva'}`}
                            onClick={() =>
                              setDraft({
                                ...draft,
                                orders: draft.orders.filter(
                                  (_, orderIndex) => orderIndex !== index,
                                ),
                              })
                            }
                          >
                            <Trash2 />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          ) : (
            <article className="packing-sheet print-packing-sheet print-sheet">
              <header className="packing-print-header">
                <h1>ALBARAN PEDIDO ON-LINE</h1>
                <div className="packing-print-meta">
                  <p>
                    <b>COLEGIO:</b>
                    <span>{selected.school}</span>
                  </p>
                  <p>
                    <b>FECHA:</b>
                    <span>{displayDate(selected.shippingDate)}</span>
                  </p>
                </div>
                <img
                  className="packing-print-logo"
                  src="/paddy-logo-granate.png"
                  alt="Paddy"
                />
              </header>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Nº PEDIDO</th>
                      <th>NOMBRE</th>
                      <th>TIPO PEDIDO</th>
                      <th>FECHA PEDIDO</th>
                      <th>FECHA ENVÍO</th>
                      <th>FIRMA</th>
                      <th>TELEFONO</th>
                      <th>CAJA</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.orders.map((order) => (
                      <tr
                        key={order.id}
                        className={order.schoolMismatch ? 'mismatch' : ''}
                      >
                        <td>{order.orderNumber}</td>
                        <td>{order.customerName}</td>
                        <td>{packingListType(order.orderNumber)}</td>
                        <td>
                          {order.orderDate
                            ? order.orderDate.split('-').reverse().join('/')
                            : ''}
                        </td>
                        <td>
                          {selected.shippingDate.split('-').reverse().join('/')}
                        </td>
                        <td></td>
                        <td>{order.phone}</td>
                        <td>{order.box}</td>
                      </tr>
                    ))}
                    {Array.from(
                      { length: Math.max(0, 14 - selected.orders.length) },
                      (_, index) => (
                        <tr className="print-blank-row" key={`blank-${index}`}>
                          <td></td>
                          <td></td>
                          <td></td>
                          <td></td>
                          <td></td>
                          <td></td>
                          <td></td>
                          <td></td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
              {selected.orders.some((order) => order.schoolMismatch) && (
                <p className="warning no-print">
                  Las filas rojas pueden corresponder a otro colegio. Revísalas
                  antes del envío.
                </p>
              )}
            </article>
          )}
        </section>
      )}
      {scannerOpen && (
        <div
          className="qr-scanner-overlay no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Escanear etiqueta"
        >
          <section className="qr-scanner-dialog">
            <header>
              <div>
                <QrCode />
                <span>
                  <b>Escanear etiqueta</b>
                  <small>La referencia se añadirá a la caja activa.</small>
                </span>
              </div>
              <button
                type="button"
                onClick={closeQrScanner}
                aria-label="Cerrar lector"
              >
                <X />
              </button>
            </header>
            <div className="qr-camera">
              <video ref={scannerVideoRef} muted playsInline />
              <span aria-hidden="true" />
            </div>
            <p>{scannerMessage}</p>
            <Button type="button" variant="outline" onClick={closeQrScanner}>
              Cancelar
            </Button>
          </section>
        </div>
      )}
    </main>
  );
}

// Diálogo de confirmación que evita borrar un PackingList accidentalmente.
function DeleteButton({ onDelete }: { onDelete: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={<Button variant="outline" className="delete-button" />}
      >
        <Trash2 /> Eliminar
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Eliminar este PackingList?</AlertDialogTitle>
          <AlertDialogDescription>
            Se borrará el PackingList y todos sus pedidos. Esta acción no se
            puede deshacer.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction className="confirm-delete" onClick={onDelete}>
            Sí, eliminar
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
