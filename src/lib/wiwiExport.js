// Export the guest list as an Excel file for upload to WiWi (RSVP service).
//
// Matches WiWi's upload template (excelTemplateV3.xlsx): one RTL sheet, these
// exact headers in row 1 in this order. The template says not to rename,
// remove or reorder columns. Phones may be local (with or without dashes) or
// 972-prefixed; foreign numbers must carry their country code. Guests who
// should not be contacted are still uploaded and are marked inside WiWi.
import * as XLSX from 'xlsx';

export const WIWI_HEADERS = ['שם מלא', 'טלפון', 'קבוצה', 'מוזמנים (לא חובה)', 'צפי הגעה (לא חובה)', 'הערות (לא חובה)'];

/** Israeli phone → local "05XXXXXXXX" digits; foreign stays as country code + digits; '' when missing. */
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
    // צפי הגעה: only when the guest already confirmed with a known count
    const expected = g.status === 'אישר' && g.confirmed_people != null ? g.confirmed_people : '';
    rows.push([name, phone, group, g.total_people || 1, expected, g.notes || '']);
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
  ws['!cols'] = [{ wch: 24 }, { wch: 14 }, { wch: 28 }, { wch: 16 }, { wch: 18 }, { wch: 30 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'גיליון1');
  wb.Workbook = { Views: [{ RTL: true }] }; // right-to-left, like WiWi's template
  return wb;
}
