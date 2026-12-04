import { Download, ExternalLink, FileText, Printer, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { IncidentRecord as Incident } from '@/lib/incident-record';

type OrderDocumentType = 'invoice' | 'packing-slip';

export function OrderDocuments({
  incident,
  documentLoading,
  onDownloadDocument,
  onRefresh,
  onOpenWooCommerce,
  onView,
  onPrint,
}: {
  incident: Incident | null;
  documentLoading: OrderDocumentType | null;
  onDownloadDocument: (type: OrderDocumentType) => void;
  onRefresh: () => void;
  onOpenWooCommerce: () => void;
  onView: (incident: Incident) => void;
  onPrint: (incident: Incident) => void;
}) {
  return (
    <article className="info-card documents-card">
      <div className="card-title">
        <FileText />
        <div>
          <h3>Documentos del pedido</h3>
        </div>
      </div>
      <div className="result-actions">
        <Button
          variant="outline"
          disabled={Boolean(documentLoading)}
          onClick={() => onDownloadDocument('invoice')}
        >
          {documentLoading === 'invoice' ? (
            <RefreshCw className="spin" />
          ) : (
            <Download />
          )}{' '}
          Factura
        </Button>
        <Button
          variant="outline"
          disabled={Boolean(documentLoading)}
          onClick={() => onDownloadDocument('packing-slip')}
        >
          {documentLoading === 'packing-slip' ? (
            <RefreshCw className="spin" />
          ) : (
            <FileText />
          )}{' '}
          Albarán devolución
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
