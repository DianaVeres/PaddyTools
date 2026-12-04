import { Download, ExternalLink, FileText, Printer, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { IncidentRecord as Incident } from '@/lib/incident-record';

export function OrderDocuments({
  incident,
  orderId,
  invoiceLoading,
  onDownloadInvoice,
  onRefresh,
  onOpenWooCommerce,
  onView,
  onPrint,
}: {
  incident: Incident | null;
  orderId: number;
  invoiceLoading: boolean;
  onDownloadInvoice: () => void;
  onRefresh: () => void;
  onOpenWooCommerce: () => void;
  onView: (incident: Incident) => void;
  onPrint: (incident: Incident) => void;
}) {
  const returnSlip = new URL('https://paddy.es/generadorpdf/generardevolucion.php');
  returnSlip.searchParams.set('order_id', String(orderId));
  return (
    <article className="info-card documents-card">
      <div className="card-title">
        <FileText />
        <div>
          <h3>Documentos del pedido</h3>
        </div>
      </div>
      <div className="order-document-actions">
        <Button
          variant="outline"
          disabled={invoiceLoading}
          onClick={onDownloadInvoice}
        >
          {invoiceLoading ? (
            <RefreshCw className="spin" />
          ) : (
            <Download />
          )}{' '}
          Factura
        </Button>
        <Button variant="outline" nativeButton={false}
          render={<a href={returnSlip.href} target="_blank" rel="noopener noreferrer" />}>
          <FileText /> Albarán devolución
        </Button>
        <Button variant="outline" onClick={onRefresh}>
          <RefreshCw /> Actualizar
        </Button>
        <Button variant="outline" onClick={onOpenWooCommerce}>
          <ExternalLink /> Abrir en WooCommerce
        </Button>
      </div>
      {incident ? (
        <div className="document-row">
          <span className="document-icon">
            <FileText />
          </span>
          <div>
            <b>Incidencia #{incident.orderNumber}</b>
            <small>
              {incident.incidentDate || 'Fecha no indicada'} ·{' '}
              {incident.solved ? 'Resuelta' : 'Pendiente'}
            </small>
          </div>
          <Button variant="outline" onClick={() => onView(incident)}>
            Ver
          </Button>
          <Button variant="outline" onClick={() => onPrint(incident)}>
            <Printer /> Reimprimir
          </Button>
        </div>
      ) : (
        <p className="documents-empty">
          Este pedido todavía no tiene documentos de incidencia.
        </p>
      )}
    </article>
  );
}
