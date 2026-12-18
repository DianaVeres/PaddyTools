'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de PaddyTools.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, FileText, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  incidentLabelLines,
  type IncidentRecord as Incident,
} from '@/lib/incident-record';
import { canDeleteIncidents } from '@/lib/permissions';
import {
  filterIncidentRegistry,
  filterReservationRegistry,
} from '@/lib/dashboard-registry-filter';
import { reservationArticlesForSchool } from '@/lib/dashboard-reservation-options';
import { mondayUpdateItemIds } from '@/lib/dashboard-monday-updates';
import {
  emptyConnectedSearchMessage,
  hasConnectedSearchResults,
} from '@/lib/dashboard-search-results';
import {
  fetchIncidentRegistry,
  fetchHotlineContacts,
  fetchSessionUser,
  fetchMondayUpdates,
  fetchOrderDocument,
  fetchOrderNotes,
  fetchReservationOptions,
  fetchReservations,
  fetchShippingMatches,
  patchIncident,
  postOrderNote,
  removeIncident,
  removeOrderNote,
  closeSession,
  runMondayMaintenance,
  saveMondayReservation,
  searchConnectedRecords,
  searchExactConnected,
  setRemoteReturnAttended,
} from '@/lib/dashboard-api';
import {
  foldSearchText as folded,
  isExactRecordReference,
  isWooOrderReference,
  linkedWooOrderReference,
  normalizeReferenceInput,
  reservationStorageReference,
  shippingReferences,
} from '@/lib/global-search';
import { printStandaloneLabel } from '@/lib/label-print';
import { reservationLabelDestination } from '@/lib/reservation-preparation';
import { createIncidentHref } from '@/lib/incident-navigation';
import {
  createDeliveryEmailDraft,
  deliveryKindFromText,
  updateDeliveryEmailDraft,
  type DeliveryEmailDraft as EmailDraft,
} from '@/lib/delivery-message';
import { buildEmailLink, buildWhatsAppLink } from '@/lib/contact-links';
import {
  beginAutomaticWork,
  cancelAutomaticWork,
  completeAutomaticWork,
} from '@/lib/kpi-auto-timer';
import { validateReservationDraft } from '@/lib/dashboard-form-rules';
import {
  reservationArticleIdForCode,
  reservationSchoolOption,
  reservationSchoolFromArticle,
  reservationPrefillStorageKey,
  type ReservationPrefill,
} from '@/lib/reservation-prefill';
import { useDraggableDialog } from '@/lib/use-draggable-dialog';
import {
  normalizeOrderNoteContent,
  normalizeOrderNoteReference,
  type OrderNoteKind,
  type OrderNoteRecord as OrderNote,
} from '@/lib/order-note';
import type { StoreTicketRecord as StoreTicket } from '@/lib/store-ticket';
import type { HotlineOrderContact } from '@/lib/hotline-order-history';
import type {
  DashboardModal as Modal,
  DashboardMondayRecord as MondayRecord,
  DashboardOrder as Order,
  DashboardShipment as Shipment,
  MondayUpdate,
  OrderSearchMatch,
  ReservationDraft,
  ReservationOptions,
  SessionUser,
} from '@/lib/dashboard-types';
import {
  DashboardField as Field,
  formatDashboardDate as fmt,
} from '@/components/dashboard/common';
import { OrderItems as Items } from '@/components/dashboard/order-items';
import { StoreTicketCard } from '@/components/dashboard/store-ticket-card';
import { OrderActivity } from '@/components/dashboard/order-activity';
import { OrderMovements } from '@/components/dashboard/order-movements';
import { OrderDocuments } from '@/components/dashboard/order-documents';
import { OrderNotesCard } from '@/components/dashboard/order-notes-card';
import { MondayUpdatesCard } from '@/components/dashboard/monday-updates-card';
import { HotlineContactsCard } from '@/components/dashboard/hotline-contacts-card';
import { OrderFollowUp } from '@/components/dashboard/order-follow-up';
import { OrderSummary } from '@/components/dashboard/order-summary';
import { OrderHeading } from '@/components/dashboard/order-heading';
import { OrderLinkedRecords } from '@/components/dashboard/order-linked-records';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import { GlobalSearchPanel } from '@/components/dashboard/global-search-panel';
import { DashboardFeedback } from '@/components/dashboard/dashboard-feedback';
import { ConnectedResults } from '@/components/dashboard/connected-results';
import { PrintSheets } from '@/components/dashboard/print-sheets';
import { IncidentDocumentDialog } from '@/components/dashboard/incident-document-dialog';
import { CreateIncidentButton } from '@/components/dashboard/create-incident-button';
import { ReservationFormDialog } from '@/components/dashboard/reservation-form-dialog';
import { CustomerMessageDialog } from '@/components/dashboard/customer-message-dialog';
import { ShippingHistoryDialog } from '@/components/dashboard/shipping-history-dialog';
import { ReservationRegistryDialog } from '@/components/dashboard/reservation-registry-dialog';
import { IncidentRegistryDialog } from '@/components/dashboard/incident-registry-dialog';
import { ReservationResultDialog } from '@/components/dashboard/reservation-result-dialog';

/** Renderiza la pantalla principal de PaddyTools y coordina sus interacciones. */
export default function Home() {
  const today = new Date().toLocaleDateString('en-CA');
  const [query, setQuery] = useState('');
  const [orderSearchMatches, setOrderSearchMatches] = useState<
    OrderSearchMatch[]
  >([]);
  const [incidentSearchMatches, setIncidentSearchMatches] = useState<
    Incident[]
  >([]);
  const [order, setOrder] = useState<Order | null>(null);
  const [incident, setIncident] = useState<Incident | null>(null);
  const [mondayRecords, setMondayRecords] = useState<MondayRecord[]>([]);
  const [ticket, setTicket] = useState<StoreTicket | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [modal, setModal] = useState<Modal>(null);
  const [saved, setSaved] = useState('');
  const [returnUpdating, setReturnUpdating] = useState(false);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const reservationDialog = useDraggableDialog();
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [hotlineContacts, setHotlineContacts] = useState<HotlineOrderContact[]>(
    [],
  );
  const [hotlineLoading, setHotlineLoading] = useState(false);
  const [hotlineError, setHotlineError] = useState('');
  const hotlineReference =
    order?.number ||
    mondayRecords.find((record) => record.kind === 'reserva')?.reference ||
    incident?.orderNumber ||
    '';

  useEffect(() => {
    if (!hotlineReference) {
      setHotlineContacts([]);
      setHotlineError('');
      setHotlineLoading(false);
      return;
    }
    let current = true;
    setHotlineLoading(true);
    setHotlineError('');
    void fetchHotlineContacts(hotlineReference)
      .then((contacts) => {
        if (current) setHotlineContacts(contacts);
      })
      .catch((loadError) => {
        if (current)
          setHotlineError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudo consultar Hotline.',
          );
      })
      .finally(() => {
        if (current) setHotlineLoading(false);
      });
    return () => {
      current = false;
    };
  }, [hotlineReference]);

  useEffect(() => {
    void fetchSessionUser()
      .then(async (user) => {
        setSessionUser(user);
        const initialParams = new URLSearchParams(window.location.search);
        if (initialParams.get('createReservation') === '1') {
          const storedPrefill = window.sessionStorage.getItem(
            reservationPrefillStorageKey,
          );
          window.sessionStorage.removeItem(reservationPrefillStorageKey);
          window.history.replaceState({}, '', window.location.pathname);
          if (storedPrefill) {
            try {
              const prefill = JSON.parse(storedPrefill) as ReservationPrefill;
              setQuery(prefill.reference);
              await openReservation(undefined, prefill);
            } catch {
              setSaved('No se pudieron recuperar los datos de la reserva.');
            }
          }
        }
        const initialView = initialParams.get('view');
        if (initialView === 'incidencias') {
          window.history.replaceState({}, '', window.location.pathname);
          await openRegistry('registro');
        }
        const initialOrder = initialParams.get('order');
        if (initialOrder) {
          setQuery(initialOrder);
          const incidentId = initialParams.get('incidentId');
          if (incidentId) await search(undefined, initialOrder, incidentId);
          else await search(undefined, initialOrder);
        }
        const pendingDelete = initialParams.get('deleteIncident');
        if (pendingDelete) {
          window.history.replaceState({}, '', window.location.pathname);
          if (!canDeleteIncidents(user)) {
            window.alert(
              'Tu usuario no tiene permiso para eliminar incidencias.',
            );
            return;
          }
          if (
            !window.confirm(
              `¿Eliminar la incidencia #${pendingDelete}? No volverá a aparecer en el registro.`,
            )
          )
            return;
          await removeIncident({ orderNumber: pendingDelete });
          window.location.assign('/');
        }
      })
      .catch(() => window.location.assign('/login'));
  }, []);

  async function logout() {
    await closeSession();
    window.location.assign('/login');
  }

  useEffect(() => {
    if (
      new URLSearchParams(window.location.search).get('cleanup') !==
      'f8626767-5497-41dd-8d0a-cc43668155d8'
    )
      return;
    void runMondayMaintenance('f8626767-5497-41dd-8d0a-cc43668155d8')
      .then((result) => {
        setSaved(
          result.removed
            ? 'Columna ETIQUETA eliminada de Monday.'
            : result.message || 'La columna ETIQUETA ya no existe.',
        );
      })
      .catch((error) =>
        setSaved(
          error instanceof Error
            ? error.message
            : 'No se pudo eliminar la columna ETIQUETA.',
        ),
      );
  }, []);
  const [shipments, setShipments] = useState<Shipment[] | null>(null);
  const [shippingLoading, setShippingLoading] = useState(false);
  const [shippingOpen, setShippingOpen] = useState(false);
  const [shippingReference, setShippingReference] = useState('');
  const [shippingError, setShippingError] = useState('');
  const shippingRequest = useRef<AbortController | null>(null);
  useEffect(() => () => shippingRequest.current?.abort(), []);
  const [reservationDraft, setReservationDraft] = useState<ReservationDraft>({
    reference: '',
    customerId: '',
    customerName: '',
    phone: '',
    customerEmail: '',
    school: '',
    date: today,
    articleId: '',
    size: '',
    units: 1,
    sentUnits: 0,
    pending: 0,
    paid: 'SÍ',
    observations: 'ENTREGA COLEGIO',
    status: '',
    endDate: '',
    productionDate: '',
    estimatedProduction: '',
    formula: '',
  });
  const [reservationOptions, setReservationOptions] =
    useState<ReservationOptions | null>(null);
  const [newReservationCustomer, setNewReservationCustomer] = useState(false);
  const [reservationLoading, setReservationLoading] = useState(false);
  const [reservationSaving, setReservationSaving] = useState(false);
  const [reservationReturnTo, setReservationReturnTo] = useState('');
  const [reservationRows, setReservationRows] = useState<MondayRecord[]>([]);
  const [reservationsLoading, setReservationsLoading] = useState(false);
  const [editingReservationId, setEditingReservationId] = useState('');
  const [registryRows, setRegistryRows] = useState<Incident[]>([]);
  const [deletingIncident, setDeletingIncident] = useState('');
  const [registryLoading, setRegistryLoading] = useState(false);
  const [registryFilter, setRegistryFilter] = useState('');
  const [showReceivedPickups, setShowReceivedPickups] = useState(false);
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(
    null,
  );
  const [printIncident, setPrintIncident] = useState<Incident | null>(null);
  const [printMode, setPrintMode] = useState<'document' | 'label'>('document');
  const [createdReservation, setCreatedReservation] =
    useState<MondayRecord | null>(null);
  const [printReservation, setPrintReservation] = useState<MondayRecord | null>(
    null,
  );
  const [reservationPrintMode, setReservationPrintMode] = useState<
    'card' | 'label'
  >('card');
  const [orderNotes, setOrderNotes] = useState<OrderNote[]>([]);
  const noteRequest = useRef<AbortController | null>(null);
  const [mondayUpdates, setMondayUpdates] = useState<MondayUpdate[]>([]);
  const [mondayUpdatesLoading, setMondayUpdatesLoading] = useState(false);
  const [notesLoading, setNotesLoading] = useState(false);
  const [noteDeletingId, setNoteDeletingId] = useState('');
  const [noteKind, setNoteKind] = useState<OrderNoteKind>('nota');
  const [noteDraft, setNoteDraft] = useState('');
  const [emailDraft, setEmailDraft] = useState<EmailDraft | null>(null);
  const normalized = useMemo(() => normalizeReferenceInput(query), [query]);
  const noteReference = normalizeOrderNoteReference(
    order?.number ||
    mondayRecords.find((record) => record.kind === 'reserva')?.reference ||
    incident?.orderNumber,
  );
  const mondayUpdateIds = useMemo(
    () => mondayUpdateItemIds(mondayRecords),
    [mondayRecords],
  );
  const linkedOrderNumber = useMemo(
    () => linkedWooOrderReference(normalized),
    [normalized],
  );
  const reservationArticles = useMemo(() => {
    const articles = reservationOptions?.articles || [];
    const filtered = reservationArticlesForSchool(
      articles,
      reservationDraft.school,
    );
    const selected = articles.find(
      (article) => article.id === reservationDraft.articleId,
    );
    return selected && !filtered.some((article) => article.id === selected.id)
      ? [selected, ...filtered]
      : filtered;
  }, [reservationDraft.articleId, reservationDraft.school, reservationOptions]);

  function openEmailComposer(
    input: Omit<EmailDraft, 'subject' | 'body' | 'carrier' | 'trackingNumber'>,
  ) {
    setEmailDraft(createDeliveryEmailDraft(input));
    setModal('email');
    setSaved('');
  }

  function updateGeneratedEmail(changes: Partial<EmailDraft>) {
    setEmailDraft((current) => {
      if (!current) return current;
      return updateDeliveryEmailDraft(current, changes);
    });
  }

  async function openOrderEmail() {
    if (!order) return;
    const method = folded(order.shippingMethod);
    const delivery = deliveryKindFromText(method, 'domicilio');
    const linkedReservation = mondayRecords.find(
      (record) => record.kind === 'reserva',
    );
    let school = linkedReservation?.school || '';
    // En los pedidos de colegio, PackingList es la fuente principal del colegio.
    if (delivery === 'colegio' && !school) {
      try {
        school = (await fetchShippingMatches(order.number))[0]?.school || '';
      } catch {
        // El colegio seguirá siendo editable si PackingList no responde.
      }
    }
    openEmailComposer({
      to: order.customer.email,
      phone: order.customer.phone,
      customerName: order.customer.name || 'cliente',
      recordKind: 'pedido',
      reference: order.number,
      school,
      delivery,
    });
  }

  function openReservationEmail(record: MondayRecord) {
    const observation = folded(record.observations);
    const delivery = deliveryKindFromText(observation, 'tienda');
    openEmailComposer({
      to: record.customerEmail || '',
      phone: record.phone || '',
      customerName: record.customer || 'cliente',
      recordKind: record.kind,
      reference: record.reference || record.id,
      school: record.school || '',
      delivery,
    });
  }

  async function copyEmailText() {
    if (!emailDraft) return;
    try {
      await navigator.clipboard.writeText(emailDraft.body);
      setSaved('Texto del email copiado.');
    } catch {
      setSaved(
        'No se pudo copiar automáticamente. Puedes seleccionar el texto en el cuadro.',
      );
    }
  }

  function launchEmail() {
    if (!emailDraft) return;
    const link = buildEmailLink(
      emailDraft.to,
      emailDraft.subject,
      emailDraft.body,
    );
    if (!link) {
      setSaved('Indica un email válido del cliente.');
      return;
    }
    window.location.href = link;
  }

  function launchWhatsApp() {
    if (!emailDraft) return;
    const link = buildWhatsAppLink(emailDraft.phone, emailDraft.body);
    if (!link) {
      setSaved(
        'Indica un teléfono válido del cliente, incluyendo el prefijo si no es español.',
      );
      return;
    }
    window.location.href = link;
  }
  async function search(
    event?: FormEvent,
    selectedOrderNumber?: string,
    selectedIncidentId?: string,
  ) {
    event?.preventDefault();
    const searchTerm = (selectedOrderNumber || normalized).trim();
    if (!searchTerm) {
      setError('Introduce un número de pedido, un nombre o un teléfono.');
      return;
    }
    setLoading(true);
    setError('');
    setSaved('');
    setOrder(null);
    setIncident(null);
    setMondayRecords([]);
    setTicket(null);
    setOrderSearchMatches([]);
    setIncidentSearchMatches([]);
    try {
      const selectedLinkedOrderNumber = linkedWooOrderReference(searchTerm);
      const isWooOrder = isWooOrderReference(selectedLinkedOrderNumber);
      const isExactReference = isExactRecordReference(
        selectedLinkedOrderNumber,
      );
      const numericPhone = !query.trim().startsWith('#') && /^(?:00)?\d{9,15}$/.test(searchTerm);
      if (!isWooOrder && (!isExactReference || numericPhone) && !selectedOrderNumber) {
        const [matches, exact] = await Promise.all([
          searchConnectedRecords(searchTerm, {
            onWooMatches: (matches) => {
              setOrderSearchMatches(matches);
              if (!numericPhone && matches.length) setLoading(false);
            },
            onMondayMatches: (records) => {
              setMondayRecords(records);
              if (!numericPhone && records.length) setLoading(false);
            },
            onIncidentMatches: (matches) => {
              setIncidentSearchMatches(matches);
              if (!numericPhone && matches.length) setLoading(false);
            },
          }),
          numericPhone
            ? searchExactConnected({ reference: searchTerm, ticketReference: searchTerm, wooOrder: false }).catch(() => null)
            : null,
        ]);
        const { wooMatches, mondayMatches, incidentMatches } = matches;
        setOrderSearchMatches(wooMatches);
        setMondayRecords(mondayMatches.length ? mondayMatches : exact?.mondayRecords || []);
        setIncidentSearchMatches(incidentMatches);
        if (exact?.ticket) setTicket(exact.ticket);
        if (exact?.incident) setIncident(exact.incident);
        if (
          !exact?.found &&
          !hasConnectedSearchResults(wooMatches, mondayMatches, incidentMatches)
        )
          setError(emptyConnectedSearchMessage(searchTerm));
        return;
      }
      const result = await searchExactConnected(
        {
          reference: selectedLinkedOrderNumber,
          ticketReference: searchTerm,
          incidentId: selectedIncidentId,
          wooOrder: isWooOrder,
        },
        {
          onOrder: (foundOrder) => {
            setOrder(foundOrder);
            setLoading(false);
          },
          onIncident: setIncident,
          onMondayRecords: setMondayRecords,
          onTicket: setTicket,
        },
      );
      if (result.order) setOrder(result.order);
      if (result.incident) setIncident(result.incident);
      setMondayRecords(result.mondayRecords);
      if (result.ticket) setTicket(result.ticket);
      if (!result.found)
        setError(
          isWooOrder
            ? result.errors.join(' · ') ||
                'No se encontró información para este número de pedido.'
            : `El ticket ${searchTerm} todavía no está sincronizado desde DetallWPF. Abre Reimpresión de Ticket, selecciónalo y ejecuta “sincronizar-ticket-actual.cmd”.`,
        );
    } catch {
      setError('No se pudo conectar con los registros. Inténtalo de nuevo.');
    } finally {
      setLoading(false);
    }
  }
  async function updateReturnAttended(attended: boolean) {
    if (!order || returnUpdating) return;
    setReturnUpdating(true);
    setSaved('');
    try {
      const returnAttended = await setRemoteReturnAttended({
        orderId: order.id,
        orderNumber: order.number,
        attended,
      });
      setOrder((current) =>
        current ? { ...current, returnAttended } : current,
      );
      setSaved(
        attended
          ? 'Devolución marcada como atendida en WooCommerce.'
          : 'Devolución marcada como pendiente en WooCommerce.',
      );
    } catch (error) {
      setSaved(
        error instanceof Error
          ? error.message
          : 'No se pudo actualizar la devolución.',
      );
    } finally {
      setReturnUpdating(false);
    }
  }
  async function downloadOrderInvoice() {
    if (!order || invoiceLoading) return;
    setInvoiceLoading(true);
    setSaved('');
    try {
      const params = new URLSearchParams({
        orderId: String(order.id),
        orderNumber: order.number,
        type: 'invoice',
      });
      const url = URL.createObjectURL(await fetchOrderDocument(params));
      const link = document.createElement('a');
      link.href = url;
      link.download = `factura-${order.number}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setSaved('Factura descargada.');
    } catch (error) {
      setSaved(
        error instanceof Error
          ? error.message
          : 'No se pudo descargar el documento.',
      );
    } finally {
      setInvoiceLoading(false);
    }
  }
  async function saveOrderNote() {
    const content = normalizeOrderNoteContent(noteDraft);
    if (!noteReference || !content) {
      setSaved('Escribe una nota antes de guardarla.');
      return;
    }
    if (notesLoading) return;
    const scope = noteRequest.current;
    try {
      const note = await postOrderNote({
        orderNumber: noteReference,
        kind: noteKind,
        content,
      });
      if (scope?.signal.aborted) return;
      setOrderNotes((notes) => [note, ...notes]);
      setNoteDraft('');
      setSaved(
        order ? 'Nota guardada en el pedido.' : 'Nota guardada en la reserva.',
      );
    } catch (error) {
      if (scope?.signal.aborted) return;
      setSaved(
        error instanceof Error ? error.message : 'No se pudo guardar la nota.',
      );
    }
  }
  async function deleteOrderNote(note: OrderNote) {
    if (normalizeOrderNoteReference(note.orderNumber) !== noteReference || !noteReference || noteDeletingId) return;
    if (!window.confirm('¿Eliminar esta nota de PaddyTools?')) return;
    setNoteDeletingId(note.id);
    setSaved('');
    const scope = noteRequest.current;
    try {
      await removeOrderNote({
        id: note.id,
        orderNumber: noteReference,
      });
      if (scope?.signal.aborted) return;
      setOrderNotes((notes) =>
        notes.filter((current) => current.id !== note.id),
      );
      setSaved('Nota eliminada.');
    } catch (error) {
      if (scope?.signal.aborted) return;
      setSaved(
        error instanceof Error ? error.message : 'No se pudo eliminar la nota.',
      );
    } finally {
      setNoteDeletingId('');
    }
  }
  useEffect(() => {
    setOrderNotes([]);
    if (!noteReference) {
      setNotesLoading(false);
      return;
    }

    const controller = new AbortController();
    noteRequest.current = controller;
    setNotesLoading(true);
    void fetchOrderNotes(noteReference, controller.signal)
      .then((notes) => {
        if (!controller.signal.aborted) setOrderNotes(notes);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setSaved(error instanceof Error ? error.message : 'No se pudieron cargar las notas.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setNotesLoading(false);
      });
    return () => controller.abort();
  }, [noteReference]);
  useEffect(() => {
    if (!mondayUpdateIds) {
      setMondayUpdates([]);
      return;
    }
    let cancelled = false;
    setMondayUpdatesLoading(true);
    void fetchMondayUpdates(mondayUpdateIds)
      .then((updates) => {
        if (!cancelled) setMondayUpdates(updates);
      })
      .catch((error) => {
        if (!cancelled) {
          setMondayUpdates([]);
          setSaved(
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar los comentarios de Monday.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setMondayUpdatesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mondayUpdateIds]);
  function openIncidentWorkspace() {
    const reference =
      order?.number ||
      incident?.orderNumber ||
      mondayRecords[0]?.reference ||
      '';
    if (!reference) return;
    window.location.assign(createIncidentHref(reference));
  }
  async function openReservation(
    existing?: MondayRecord,
    prefill?: ReservationPrefill,
  ) {
    if (!existing)
      beginAutomaticWork(
        'reservation-create',
        'reservas',
        prefill?.reference ||
          order?.number ||
          mondayRecords[0]?.reference ||
          '',
      );
    else cancelAutomaticWork('reservation-create');
    reservationDialog.reset();
    setModal('reserva');
    setReservationReturnTo(existing ? '' : prefill?.returnTo || '');
    setEditingReservationId(existing?.id || '');
    setNewReservationCustomer(false);
    const customerName =
      existing?.customer ||
      prefill?.customerName ||
      order?.customer.name ||
      incident?.customerName ||
      mondayRecords[0]?.customer ||
      '';
    const sourcePhone =
      existing?.phone ||
      prefill?.phone ||
      order?.customer.phone ||
      incident?.customerPhone ||
      mondayRecords[0]?.phone ||
      '';
    const sourceCustomerEmail =
      existing?.customerEmail ||
      prefill?.customerEmail ||
      order?.customer.email ||
      incident?.customerEmail ||
      '';
    const knownCustomer = reservationOptions?.customers.find(
      (item) => folded(item.name) === folded(customerName),
    );
    const phone = sourcePhone || knownCustomer?.phone || '';
    const customerEmail = sourceCustomerEmail || knownCustomer?.email || '';
    const rawSchool =
      existing?.school ||
      prefill?.school ||
      mondayRecords[0]?.school ||
      knownCustomer?.school ||
      (reservationOptions && prefill
        ? reservationSchoolFromArticle(
            reservationOptions.schools,
            prefill.articleName,
            prefill.articleSku,
          )
        : '') ||
      '';
    const school = reservationOptions
      ? reservationSchoolOption(reservationOptions.schools, rawSchool)
      : rawSchool;
    setNewReservationCustomer(
      Boolean(prefill && customerName && !knownCustomer),
    );
    setReservationDraft((current) => ({
      ...current,
      reference:
        existing?.reference ||
        prefill?.reference ||
        order?.number ||
        incident?.orderNumber ||
        mondayRecords[0]?.reference ||
        '',
      customerId: knownCustomer?.id || '',
      customerName,
      phone,
      customerEmail,
      school,
      date: existing?.date || today,
      articleId:
        existing?.articleIds?.[0] ||
        reservationArticleIdForCode(
          reservationOptions?.articles || [],
          prefill?.articleCode || '',
        ),
      size: existing?.size || prefill?.size || '',
      units: Number(existing?.units || prefill?.units) || 1,
      sentUnits: Number(existing?.sentUnits) || 0,
      pending: existing ? Number(existing.pending) || 0 : Number(prefill?.units) || 1,
      paid: existing?.paid || 'SÍ',
      observations:
        existing?.observations || prefill?.observations || 'ENTREGA COLEGIO',
      status: existing?.status || '',
      endDate: existing?.endDate || '',
      productionDate: existing?.productionDate || '',
      estimatedProduction: existing?.estimatedProduction || '',
      formula: existing?.formula || '',
    }));
    if (reservationOptions?.articles?.length) return;
    setReservationLoading(true);
    try {
      const [data, reservations] = await Promise.all([
        fetchReservationOptions(),
        fetchReservations().catch(() => []),
      ]);
      const recoveredArticles = reservations.flatMap((record) =>
        (record.articleIds || []).map((id) => ({
          id,
          code: record.code || '',
          description: [
            record.articleDescription || record.article,
            record.school,
          ]
            .filter(Boolean)
            .join(' · '),
        })),
      );
      const articleMap = new Map(
        [...(data.articles || []), ...recoveredArticles].map((article) => [
          article.id,
          article,
        ]),
      );
      setReservationOptions({ ...data, articles: [...articleMap.values()] });
      const customer = data.customers.find(
        (item) => folded(item.name) === folded(customerName),
      );
      const loadedRawSchool =
        existing?.school ||
        prefill?.school ||
        mondayRecords[0]?.school ||
        customer?.school ||
        (prefill
          ? reservationSchoolFromArticle(
              data.schools,
              prefill.articleName,
              prefill.articleSku,
            )
          : '') ||
        '';
      const loadedSchool = reservationSchoolOption(
        data.schools,
        loadedRawSchool,
      );
      setNewReservationCustomer(Boolean(prefill && customerName && !customer));
      setReservationDraft((current) => ({
        ...current,
        customerId: customer?.id || '',
        customerName,
        phone: sourcePhone || customer?.phone || '',
        customerEmail: sourceCustomerEmail || customer?.email || '',
        school: loadedSchool,
        date: existing?.date || today,
        articleId:
          existing?.articleIds?.[0] ||
          reservationArticleIdForCode(
            [...articleMap.values()],
            prefill?.articleCode || '',
          ),
      }));
    } catch (error) {
      setSaved(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar las opciones de Monday.',
      );
    } finally {
      setReservationLoading(false);
    }
  }
  async function openReservations() {
    setModal('reservas');
    setRegistryFilter('');
    setReservationsLoading(true);
    try {
      setReservationRows(await fetchReservations());
    } catch (error) {
      setReservationRows([]);
      setSaved(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar las reservas.',
      );
    } finally {
      setReservationsLoading(false);
    }
  }
  async function saveReservation() {
    const rawReference = reservationDraft.reference;
    const reference = rawReference ? linkedWooOrderReference(rawReference) : '';
    if (!reference) return;
    if (reservationSaving) return;
    try {
      const linkedCustomerFromSearch = Boolean(
        order?.customer.name ||
        incident?.customerName ||
        mondayRecords[0]?.customer,
      );
      const validationError = validateReservationDraft(reservationDraft, {
        newCustomer: newReservationCustomer,
        linkedCustomer: linkedCustomerFromSearch,
      });
      if (validationError) {
        setSaved(validationError);
        return;
      }
      setReservationSaving(true);
      const reservationReference = reservationStorageReference(reference);
      const record = await saveMondayReservation(
        {
          id: editingReservationId || undefined,
          ...reservationDraft,
          createCustomer:
            newReservationCustomer ||
            (!reservationDraft.customerId && linkedCustomerFromSearch),
          reference: reservationReference,
        },
        Boolean(editingReservationId),
      );
      let automaticKpiWarning = '';
      try {
        if (!editingReservationId) {
          await completeAutomaticWork('reservation-create', {
            orders: 1,
            products: Math.max(1, reservationDraft.units || 1),
            notes: `Reserva ${reservationStorageReference(reference)}`,
          });
        }
      } catch {
        automaticKpiWarning =
          ' La gestión se guardó, pero no se pudo registrar automáticamente su tiempo.';
      }
      const savedMessage = editingReservationId
        ? `Reserva actualizada correctamente en Monday (${record.id}).`
        : `Reserva creada correctamente en Monday (${record.id}).`;
      setSaved(`${savedMessage}${automaticKpiWarning}`);
      const article = reservationOptions?.articles.find(
        (item) => item.id === reservationDraft.articleId,
      );
      const savedReservation: MondayRecord = {
        id: record.id || '',
        kind: 'reserva',
        board: 'Registro Reservas',
        reference: reservationReference,
        customer: reservationDraft.customerName,
        phone: reservationDraft.phone,
        school: reservationDraft.school,
        date: reservationDraft.date,
        article: article?.description || '',
        articleDescription: article?.description || '',
        code: article?.code || '',
        size: reservationDraft.size,
        units: String(reservationDraft.units),
        sentUnits: String(reservationDraft.sentUnits),
        pending: String(reservationDraft.pending),
        paid: reservationDraft.paid,
        status: reservationDraft.status,
        observations: reservationDraft.observations,
        specialDetails: '',
        articleIds: reservationDraft.articleId
          ? [reservationDraft.articleId]
          : [],
        customerIds: reservationDraft.customerId
          ? [reservationDraft.customerId]
          : [],
        endDate: reservationDraft.endDate,
        productionDate: reservationDraft.productionDate,
        estimatedProduction: reservationDraft.estimatedProduction,
        formula: record.formula || reservationDraft.formula,
        customerEmail: reservationDraft.customerEmail,
        updatedAt: new Date().toISOString(),
      };
      setCreatedReservation(savedReservation);
      if (editingReservationId) {
        setReservationRows((rows) =>
          rows.map((item) =>
            item.id === editingReservationId ? savedReservation : item,
          ),
        );
        setEditingReservationId('');
        setModal('reservas');
      } else {
        if (reservationReturnTo) {
          setModal(null);
          window.location.assign(reservationReturnTo);
          return;
        }
        setModal('reserva-creada');
      }
    } catch (error) {
      setSaved(
        error instanceof Error && error.message
          ? error.message
          : 'No se pudo guardar. Revisa la conexión e inténtalo de nuevo.',
      );
    } finally {
      setReservationSaving(false);
    }
  }
  async function checkShipping() {
    if (!shippingReference.trim() || shippingRequest.current) return;
    const controller = new AbortController();
    shippingRequest.current = controller;
    setShippingLoading(true);
    setShippingError('');
    setShipments(null);
    try {
      const matches = await fetchShippingMatches(shippingReference.trim(), { exact: true, signal: controller.signal });
      if (!controller.signal.aborted) setShipments(matches);
    } catch (error) {
      if (!controller.signal.aborted)
        setShippingError(error instanceof Error ? error.message : 'No se pudo consultar el histórico de envíos.');
    } finally {
      if (shippingRequest.current === controller) {
        shippingRequest.current = null;
        setShippingLoading(false);
      }
    }
  }
  function openShipping() {
    setShippingReference(shippingReferences(normalized)[0] || normalized);
    setShipments(null);
    setShippingError('');
    setShippingOpen(true);
  }
  function changeShippingOpen(open: boolean) {
    if (!open) {
      shippingRequest.current?.abort();
      shippingRequest.current = null;
      setShippingLoading(false);
    }
    setShippingOpen(open);
  }
  async function openRegistry(kind: 'registro' | 'recogidas') {
    setModal(kind);
    setRegistryLoading(true);
    setRegistryFilter('');
    try {
      setRegistryRows(
        await fetchIncidentRegistry(kind === 'registro' ? 'all' : 'pickups'),
      );
    } catch (error) {
      setRegistryRows([]);
      setSaved(
        error instanceof Error
          ? error.message
          : 'No se pudo abrir el registro.',
      );
    } finally {
      setRegistryLoading(false);
    }
  }
  function showIncidentDocument(row: Incident) {
    setSelectedIncident(row);
    setModal('detalle-incidencia');
  }
  function printIncidentDocument(
    row: Incident,
    mode: 'document' | 'label' = 'document',
  ) {
    if (mode === 'label') {
      void printStandaloneLabel(incidentLabelLines(row), row.orderNumber);
      return;
    }
    setPrintMode(mode);
    setPrintIncident(row);
    setTimeout(() => {
      window.print();
      setPrintIncident(null);
    }, 100);
  }
  function requestReservationPrint(
    record: MondayRecord,
    mode: 'card' | 'label' = 'card',
  ) {
    if (mode === 'label') {
      const reference = record.reference || record.id || '';
      const rawDate = record.updatedAt?.slice(0, 10) || '';
      const shownDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? `${rawDate.slice(8, 10)}/${rawDate.slice(5, 7)}/${rawDate.slice(0, 4)}`
        : rawDate;
      void printStandaloneLabel(
        [
          record.kind === 'reserva'
            ? `RESERVA ${reference}`
            : `PRENDA ESPECIAL ${reference}`,
          `NOMBRE: ${record.customer || 'SIN NOMBRE'}`,
          `FECHA: ${shownDate}`,
          reservationLabelDestination(record, 'SIN COLEGIO'),
        ],
        reference,
      );
      return;
    }
    setReservationPrintMode(mode);
    setPrintReservation(record);
    setTimeout(() => {
      window.print();
      setPrintReservation(null);
    }, 100);
  }
  async function setPickupReceived(row: Incident, received: boolean) {
    try {
      const data = await patchIncident({
        id: row.id,
        orderNumber: row.orderNumber,
        received,
      });
      const updated = data.incident || {
        ...row,
        pickupReceived: received,
        pickupReceivedAt: received ? new Date().toISOString() : '',
      };
      setRegistryRows((rows) =>
        rows.map((item) => (item.id === row.id ? updated : item)),
      );
      if (incident?.id === row.id) setIncident(updated);
      if (selectedIncident?.id === row.id) setSelectedIncident(updated);
      setSaved(
        received
          ? `Recogida del pedido #${row.orderNumber} marcada como recibida.`
          : `Recogida del pedido #${row.orderNumber} devuelta a pendiente.`,
      );
    } catch (error) {
      setSaved(
        error instanceof Error
          ? error.message
          : 'No se pudo actualizar la recogida.',
      );
    }
  }
  async function setIncidentSolved(row: Incident, solved: boolean) {
    try {
      const data = await patchIncident({
        id: row.id,
        orderNumber: row.orderNumber,
        solved,
      });
      const updated = data.incident || {
        ...row,
        solved,
        solvedAt: solved ? new Date().toISOString() : '',
      };
      setRegistryRows((rows) =>
        rows.map((item) => (item.id === row.id ? updated : item)),
      );
      if (incident?.id === row.id) setIncident(updated);
      if (selectedIncident?.id === row.id) setSelectedIncident(updated);
      setSaved(
        solved
          ? `Incidencia #${row.orderNumber} cerrada correctamente.`
          : `Incidencia #${row.orderNumber} reabierta.`,
      );
    } catch (error) {
      setSaved(
        error instanceof Error
          ? error.message
          : 'No se pudo actualizar la incidencia.',
      );
    }
  }
  async function deleteIncident(row: Incident) {
    if (
      !window.confirm(
        `¿Eliminar definitivamente la incidencia #${row.orderNumber}? Esta acción no se puede deshacer.`,
      )
    )
      return;
    setDeletingIncident(row.orderNumber);
    try {
      await removeIncident({ id: row.id, orderNumber: row.orderNumber });
      setRegistryRows((rows) => rows.filter((item) => item.id !== row.id));
      if (incident?.id === row.id) setIncident(null);
      if (selectedIncident?.id === row.id) setSelectedIncident(null);
      setSaved(`Incidencia #${row.orderNumber} eliminada correctamente.`);
    } catch (error) {
      setSaved(
        error instanceof Error
          ? error.message
          : 'No se pudo eliminar la incidencia.',
      );
    } finally {
      setDeletingIncident('');
    }
  }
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
          name: 'buscar_pedido',
          title: 'Buscar pedido',
          description:
            'Busca un pedido real en WooCommerce y muestra su ficha.',
          inputSchema: {
            type: 'object',
            properties: { numero: { type: 'string' } },
            required: ['numero'],
            additionalProperties: false,
          },
          annotations: { readOnlyHint: true, untrustedContentHint: true },
          async execute(input: unknown) {
            const numero = String(
              (input as { numero?: unknown }).numero ?? '',
            ).trim();
            if (!numero) throw new Error('El número es obligatorio.');
            setQuery(numero);
            return { numero, estado: 'preparado' };
          },
        },
        { signal: lifecycle.signal },
      ),
    ).catch(() => undefined);
    return () => lifecycle.abort();
  }, []);
  const units = order?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const visibleRegistryRows = filterIncidentRegistry(
    registryRows,
    registryFilter,
    modal === 'recogidas',
    showReceivedPickups,
  );
  const visibleReservationRows = filterReservationRegistry(
    reservationRows,
    registryFilter,
  );

  return (
    <main className="min-h-screen bg-background text-foreground">
      <DashboardHeader
        sessionUser={sessionUser}
        onOpenKpis={() => window.location.assign('/kpis')}
        onOpenWooCommerce={() =>
          window.open('/api/woocommerce-admin', '_blank', 'noopener,noreferrer')
        }
        onOpenTechnicalSheets={() => window.location.assign('/fichas-tecnicas')}
        onOpenReservations={() => void openReservations()}
        onCreateReservation={() => void openReservation()}
        onLogout={() => void logout()}
      />
      <GlobalSearchPanel
        onOpenReservations={() => void openReservations()}
        onCreateReservation={() => void openReservation()}
        sessionUser={sessionUser}
        query={query}
        loading={loading}
        orderMatches={orderSearchMatches}
        incidentMatches={incidentSearchMatches}
        onQueryChange={setQuery}
        onSubmit={search}
        onSelectOrder={(match) => {
          setQuery(match.number);
          void search(undefined, match.number);
        }}
        onSelectIncident={(match) => {
          setQuery(match.orderNumber);
          void search(undefined, match.orderNumber, match.id);
        }}
        onOpenPackingList={() => window.location.assign('/packing-list')}
        onOpenShipping={openShipping}
        onOpenIncidents={() => window.location.assign('/incidencias')}
      />
      <DashboardFeedback
        saved={saved}
        error={error}
        loading={loading}
        hasContent={Boolean(
          order ||
          incident ||
          mondayRecords.length ||
          orderSearchMatches.length ||
          incidentSearchMatches.length ||
          ticket,
        )}
      />
      {order && (
        <div className="workspace">
          <CreateIncidentButton onClick={openIncidentWorkspace} />
          <OrderHeading order={order} />
          <div className="content-grid">
            <section className="main-column">
              <Tabs defaultValue="resumen" className="record-tabs">
                <TabsList variant="line">
                  <TabsTrigger value="resumen">Resumen</TabsTrigger>
                  <TabsTrigger value="articulos">
                    Artículos{' '}
                    <span className="count">{order.items.length}</span>
                  </TabsTrigger>
                  <TabsTrigger value="seguimiento">Envío</TabsTrigger>
                  <TabsTrigger value="notas">
                    Notas{' '}
                    <span className="count">
                      {orderNotes.length +
                        hotlineContacts.length +
                        mondayUpdates.length}
                    </span>
                  </TabsTrigger>
                  <TabsTrigger value="movimientos">
                    Movimientos{' '}
                    <span className="count">
                      {order.movements?.length || 0}
                    </span>
                  </TabsTrigger>
                  <TabsTrigger value="documentos">Documentos</TabsTrigger>
                </TabsList>
                <TabsContent value="resumen" className="tab-body">
                  <OrderSummary
                    order={order}
                    returnUpdating={returnUpdating}
                    onReturnAttendedChange={(attended) =>
                      void updateReturnAttended(attended)
                    }
                  />
                  <Items order={order} units={units} />
                  <OrderLinkedRecords
                    incident={incident}
                    mondayRecords={mondayRecords}
                    onPrintIncident={printIncidentDocument}
                    onPrintReservation={requestReservationPrint}
                    onEmailReservation={openReservationEmail}
                  />
                </TabsContent>
                <TabsContent value="articulos" className="tab-body">
                  <Items order={order} units={units} />
                </TabsContent>
                <TabsContent value="seguimiento" className="tab-body">
                  <OrderFollowUp
                    order={order}
                    onPrepareEmail={() => void openOrderEmail()}
                  />
                </TabsContent>
                <TabsContent value="notas" className="tab-body">
                  <OrderNotesCard
                    notes={orderNotes}
                    loading={notesLoading}
                    kind={noteKind}
                    draft={noteDraft}
                    deletingId={noteDeletingId}
                    onKindChange={setNoteKind}
                    onDraftChange={setNoteDraft}
                    onSave={() => void saveOrderNote()}
                    onDelete={(note) => void deleteOrderNote(note)}
                  />
                  {mondayRecords.length > 0 && (
                    <MondayUpdatesCard
                      updates={mondayUpdates}
                      loading={mondayUpdatesLoading}
                      emptyMessage="Los registros vinculados no tienen comentarios en Monday."
                    />
                  )}
                  <HotlineContactsCard
                    contacts={hotlineContacts}
                    loading={hotlineLoading}
                    error={hotlineError}
                  />
                </TabsContent>
                <TabsContent value="movimientos" className="tab-body">
                  <OrderMovements order={order} />
                </TabsContent>
                <TabsContent value="documentos" className="tab-body">
                  <OrderDocuments
                    orderId={order.id}
                    orderNumber={order.number}
                    invoiceLoading={invoiceLoading}
                    onDownloadInvoice={() => void downloadOrderInvoice()}
                    onRefresh={() => void search()}
                    onOpenWooCommerce={() => window.open(order.wooUrl, '_blank')}
                    incident={incident}
                    onView={showIncidentDocument}
                    onPrint={printIncidentDocument}
                  />
                </TabsContent>
              </Tabs>
            </section>
            <OrderActivity
              order={order}
              notes={orderNotes}
              incident={incident}
            />
          </div>
        </div>
      )}
      {!order && (incident || mondayRecords.length > 0) && (
        <ConnectedResults
          incident={incident}
          mondayRecords={mondayRecords}
          notes={orderNotes}
          notesLoading={notesLoading}
          mondayUpdates={mondayUpdates}
          mondayUpdatesLoading={mondayUpdatesLoading}
          noteKind={noteKind}
          noteDraft={noteDraft}
          noteDeletingId={noteDeletingId}
          onPrintIncident={printIncidentDocument}
          onPrintReservation={requestReservationPrint}
          onEmailReservation={openReservationEmail}
          onNoteKindChange={setNoteKind}
          onNoteDraftChange={setNoteDraft}
          onSaveNote={() => void saveOrderNote()}
          onDeleteNote={(note) => void deleteOrderNote(note)}
          onCreateIncident={openIncidentWorkspace}
          hotlineContacts={hotlineContacts}
          hotlineLoading={hotlineLoading}
          hotlineError={hotlineError}
        />
      )}
      {ticket && <StoreTicketCard ticket={ticket} />}
      <ReservationFormDialog
        open={modal === 'reserva'}
        editing={Boolean(editingReservationId)}
        loading={reservationLoading}
        saving={reservationSaving}
        offset={reservationDialog.offset}
        draft={reservationDraft}
        options={reservationOptions}
        articles={reservationArticles}
        newCustomer={newReservationCustomer}
        onClose={() => setModal(null)}
        onDraftChange={setReservationDraft}
        onNewCustomerChange={setNewReservationCustomer}
        onSave={() => void saveReservation()}
        onDragStart={reservationDialog.start}
        onDragMove={reservationDialog.move}
        onDragStop={reservationDialog.stop}
      />
      <ReservationResultDialog
        open={modal === 'reserva-creada'}
        record={createdReservation}
        onClose={() => setModal(null)}
        onPrintLabel={(record) => requestReservationPrint(record, 'label')}
        onPrint={(record) => requestReservationPrint(record)}
      />
      <CustomerMessageDialog
        open={modal === 'email'}
        draft={emailDraft}
        onClose={() => setModal(null)}
        onChange={setEmailDraft}
        onGeneratedChange={updateGeneratedEmail}
        onCopy={() => void copyEmailText()}
        onWhatsApp={launchWhatsApp}
        onEmail={launchEmail}
      />
      <ShippingHistoryDialog
        open={shippingOpen}
        loading={shippingLoading}
        reference={shippingReference}
        shipments={shipments}
        error={shippingError}
        onOpenChange={changeShippingOpen}
        onReferenceChange={(reference) => {
          setShippingReference(reference);
          setShipments(null);
          setShippingError('');
        }}
        onSearch={() => void checkShipping()}
      />
      <ReservationRegistryDialog
        open={modal === 'reservas'}
        loading={reservationsLoading}
        filter={registryFilter}
        rows={visibleReservationRows}
        onClose={() => setModal(null)}
        onFilterChange={setRegistryFilter}
        onCreate={() => void openReservation()}
        onEdit={(row) => void openReservation(row)}
        onPrintLabel={(row) => requestReservationPrint(row, 'label')}
      />
      <IncidentRegistryDialog
        mode={modal === 'registro' || modal === 'recogidas' ? modal : null}
        loading={registryLoading}
        filter={registryFilter}
        rows={visibleRegistryRows}
        showReceived={showReceivedPickups}
        canDelete={canDeleteIncidents(sessionUser)}
        deletingReference={deletingIncident}
        onClose={() => setModal(null)}
        onFilterChange={setRegistryFilter}
        onShowReceivedChange={setShowReceivedPickups}
        onView={showIncidentDocument}
        onPrint={printIncidentDocument}
        onSolve={(row) => void setIncidentSolved(row, true)}
        onDelete={(row) => void deleteIncident(row)}
        onPickupReceivedChange={(row, received) =>
          void setPickupReceived(row, received)
        }
      />
      <IncidentDocumentDialog
        open={modal === 'detalle-incidencia'}
        incident={selectedIncident}
        onClose={() => setModal(null)}
        onPrint={printIncidentDocument}
      />
      <PrintSheets
        incident={printIncident}
        incidentMode={printMode}
        reservation={printReservation}
        reservationMode={reservationPrintMode}
      />
    </main>
  );
}
