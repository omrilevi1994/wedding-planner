// Export the guest list as an Excel file for upload to WiWi (RSVP service).
//
// WiWi takes a spreadsheet of names and phone numbers, optionally grouped,
// and sends the RSVP messages by phone. They don't publish a fixed column
// template, so the headers below are the standard ones. They also line up
// with the column detection in "עדכון מ-Wiwi" (src/pages/Guests.jsx), so the
// file WiWi sends back maps onto our guests by phone.
import * as XLSX from 'xlsx';

export const WIWI_HEADERS = ['שם מלא', 'טלפון', 'כמות מוזמנים', 'קבוצה'];

/** Israeli phone → local "05XXXXXXXX" digits; '' when missing. */
export function formatWiwiPhone(phone) {
  if (!phone) return '';
  let p = String(phone).replace(/\D/g, '');
  if (p.startsWith('972')) p = '0' + p.slice(3);
  if (p.length === 9 && p.startsWith('5')) p = '0' + p;
  return p;
}

/**
 * Build WiWi rows from guests. Guests without a phone can't get an RSVP
 * message, so they are left out and returned in `skipped`. A phone that
 * appears twice is exported once (WiWi keys on phone); the later guests are
 * returned in `duplicates`.
 */
export function buildWiwiRows(guests = []) {
  const rows = [];
  const skipped = [];
  const duplicates = [];
  const seen = new Set();
  for (const g of guests) {
    const phone = formatWiwiPhone(g.phone);
    if (!phone) { skipped.push(g); continue; }
    if (seen.has(phone)) { duplicates.push(g); continue; }
    seen.add(phone);
    const name = `${g.first_name || ''} ${g.last_name || ''}`.trim();
    const group = [g.side, g.relationship].filter(Boolean).join(' - ');
    rows.push([name, phone, g.total_people || 1, group]);
  }
  return { rows, skipped, duplicates };
}

/** Workbook with the headers in row 1; phones stored as text so the leading 0 stays. */
export function buildWiwiWorkbook(rows) {
  const ws = XLSX.utils.aoa_to_sheet([WIWI_HEADERS, ...rows]);
  rows.forEach((_, i) => {
    const cell = ws[XLSX.utils.encode_cell({ r: i + 1, c: 1 })];
    if (cell) { cell.t = 's'; cell.z = '@'; }
  });
  ws['!cols'] = [{ wch: 24 }, { wch: 14 }, { wch: 12 }, { wch: 28 }];
  ws['!views'] = [{ RTL: true }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'מוזמנים');
  return wb;
}
