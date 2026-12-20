// Shared helpers for guest-list exports (CSV, Wiwi).

/**
 * Which guests an export covers. With a selection: every selected guest the
 * user may see, in any status, even ones the current filter hides (the
 * selection survives filter changes, so the export must too). Without one:
 * the filtered list as shown.
 */
export function pickExportGuests({ visibleGuests = [], filteredGuests = [], selectedIds }) {
  if (selectedIds && selectedIds.size > 0) {
    return visibleGuests.filter(g => selectedIds.has(g.id));
  }
  return filteredGuests;
}

export const GUEST_CSV_HEADERS = ['שם', 'טלפון', 'סטטוס', 'מוזמנים', 'אישרו הגעה', 'צד', 'קרבה'];

/** CSV text (no BOM) with one row per guest. */
export function buildGuestCsv(guests = []) {
  const rows = guests.map(g => [
    `${g.first_name || ''} ${g.last_name || ''}`.trim(),
    g.phone || '',
    g.status || '',
    g.total_people || 1,
    g.confirmed_people ?? '',
    g.side || '',
    g.relationship || '',
  ]);
  return [GUEST_CSV_HEADERS, ...rows]
    .map(row => row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
    .join('\n');
}
