export const externalPickupVersion = (createdAt: string) => new Date(Date.parse(createdAt) || 0);

export const SIGNATURE_WIDTH = 600;
export const SIGNATURE_HEIGHT = 220;
export const MAX_SIGNATURE_POINTS = 5000;
export type SignaturePoint = [number, number];
export type PickupSignature = SignaturePoint[][];

export function isPickupSignature(value: unknown): value is PickupSignature {
  if (!Array.isArray(value) || !value.length || value.length > 200) return false;
  let points = 0;
  let movement = false;
  for (const stroke of value) {
    if (!Array.isArray(stroke) || !stroke.length || (points += stroke.length) > MAX_SIGNATURE_POINTS) return false;
    for (const point of stroke) {
      if (!Array.isArray(point) || point.length !== 2 ||
          !Number.isInteger(point[0]) || !Number.isInteger(point[1]) ||
          point[0] < 0 || point[0] > SIGNATURE_WIDTH ||
          point[1] < 0 || point[1] > SIGNATURE_HEIGHT) return false;
      if (Math.hypot(point[0] - stroke[0][0], point[1] - stroke[0][1]) >= 4) movement = true;
    }
  }
  return movement;
}

export function readPickupSignature(value: string): PickupSignature | null {
  try {
    const parsed: unknown = JSON.parse(value);
    return isPickupSignature(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export const storePickupDate = (date: Date) => new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric',
}).format(date);
