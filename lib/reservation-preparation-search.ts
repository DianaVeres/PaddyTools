import type { DashboardMondayRecord } from './dashboard-types.ts';
import { foldSearchText } from './global-search.ts';
import { mondayReservationBaseReference } from './monday-mapping.ts';
import { reservationArticleCodeFromSku } from './reservation-prefill.ts';
import { canPrepareReservation, isStorePickupReservation, reservationReference, reservationSizeLabel } from './reservation-preparation.ts';

type ReservationMatch = {
  row: DashboardMondayRecord;
  size: string;
  baseReference: string;
  storePickup: boolean;
  searchReference: string;
  searchCode: string;
};

export function indexReservationPreparation(rows: readonly DashboardMondayRecord[]) {
  const byReference = new Map<string, DashboardMondayRecord[]>();
  const byArticle = new Map<string, ReservationMatch[]>();
  const searchable: ReservationMatch[] = [];

  for (const row of rows) {
    const reference = reservationReference(row.reference);
    const group = byReference.get(reference);
    if (group) group.push(row);
    else byReference.set(reference, [row]);

    if (!canPrepareReservation(row)) continue;
    const match = {
      row,
      size: reservationSizeLabel(row.size),
      baseReference: reservationReference(mondayReservationBaseReference(row.reference)),
      storePickup: isStorePickupReservation(row.observations),
      searchReference: foldSearchText(row.reference),
      searchCode: foldSearchText(row.code),
    };
    searchable.push(match);
    const article = reservationArticleCodeFromSku(row.code);
    const matches = byArticle.get(article);
    if (matches) matches.push(match);
    else byArticle.set(article, [match]);
  }

  return { byReference, byArticle, searchable };
}

export function searchReservationPreparation(index: ReturnType<typeof indexReservationPreparation>, filter: string) {
  const query = foldSearchText(filter);
  if (!query) return [];
  if (/^\d+[a-z]*$/i.test(filter.trim())) return index.byArticle.get(query.toUpperCase()) ?? [];
  return index.searchable.filter((match) =>
    match.searchReference.includes(query) || match.searchCode.includes(query));
}
