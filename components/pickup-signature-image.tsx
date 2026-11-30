import type { ComponentProps } from 'react';
import { SIGNATURE_HEIGHT, SIGNATURE_WIDTH, type PickupSignature } from '@/lib/store-pickup';

export function PickupSignatureImage({ signature, ...props }: ComponentProps<'svg'> & { signature: PickupSignature }) {
  return <svg viewBox={`0 0 ${SIGNATURE_WIDTH} ${SIGNATURE_HEIGHT}`} preserveAspectRatio="none" role="img"
    aria-label="Firma de recogida" {...props}>
    {signature.map((stroke, index) => <polyline key={index} points={stroke.map((point) => point.join(',')).join(' ')}
      fill="none" stroke="#142b43" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />)}
  </svg>;
}
