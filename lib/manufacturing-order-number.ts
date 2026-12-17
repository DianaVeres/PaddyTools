export function isManufacturingOrderNumber(value: unknown): value is `OF${string}` {
  return typeof value === 'string' && /^OF(?!0000)\d{4}$/.test(value);
}

export function manufacturingReferenceSequence(value: string) {
  const match = /^(?:OF[ -]*)?(\d+)$/i.exec(value.trim());
  return match ? Number(match[1]) : null;
}

export function manufacturingCaptureFilename(orderNumber: string) {
  return isManufacturingOrderNumber(orderNumber)
    ? `${orderNumber}.png`
    : `OF-${orderNumber || 'borrador'}.png`;
}
