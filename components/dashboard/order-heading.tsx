import { formatDashboardDate as fmt } from '@/components/dashboard/common';
import type { DashboardOrder as Order } from '@/lib/dashboard-types';

export function OrderHeading({ order }: { order: Order }) {
  return (
    <div className="result-heading">
      <div>
        <span className="result-label">Resultado en WooCommerce</span>
        <div className="title-row">
          <h2>Pedido #{order.number}</h2>
          <span
            className={`status ${['completed', 'processing'].includes(order.status) ? 'status-green' : 'status-amber'}`}
          >
            {order.statusLabel}
          </span>
        </div>
        <p>Actualizado {fmt(order.dateModified)}</p>
      </div>
    </div>
  );
}
