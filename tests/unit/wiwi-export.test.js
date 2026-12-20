import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { WIWI_HEADERS, formatWiwiPhone, buildWiwiRows, buildWiwiWorkbook } from '@/lib/wiwiExport';

describe('formatWiwiPhone', () => {
  it('normalizes Israeli numbers to local 0XXXXXXXXX', () => {
    expect(formatWiwiPhone('050-123-4567')).toBe('0501234567');
    expect(formatWiwiPhone('+972 50 123 4567')).toBe('0501234567');
    expect(formatWiwiPhone('972501234567')).toBe('0501234567');
    expect(formatWiwiPhone('501234567')).toBe('0501234567');
  });

  it('keeps foreign numbers with their country code', () => {
    expect(formatWiwiPhone('+44 1234 567890')).toBe('441234567890');
  });

  it('returns empty string for missing phones', () => {
    expect(formatWiwiPhone('')).toBe('');
    expect(formatWiwiPhone(null)).toBe('');
    expect(formatWiwiPhone(undefined)).toBe('');
  });
});

describe('buildWiwiRows', () => {
  const guests = [
    { first_name: 'דנה', last_name: 'כהן', phone: '050-1111111', total_people: 2, confirmed_people: 2, status: 'אישר', side: 'כלה - אמא', relationship: 'משפחה', notes: 'לבדוק עם סבתא' },
    { first_name: 'יוסי', last_name: '', phone: '+972521234567', side: 'חתן', relationship: null },
    { first_name: 'אין', last_name: 'טלפון', phone: '', total_people: 3, side: 'משותף', relationship: 'חברים' },
  ];

  it('maps guests to the WiWi template columns', () => {
    const { rows } = buildWiwiRows(guests);
    // שם מלא | טלפון | קבוצה | מוזמנים | צפי הגעה | הערות
    expect(rows[0]).toEqual(['דנה כהן', '0501111111', 'כלה - אמא - משפחה', 2, 2, 'לבדוק עם סבתא']);
    expect(rows[1]).toEqual(['יוסי', '0521234567', 'חתן', 1, '', '']);
  });

  it('fills expected arrivals only for guests who confirmed', () => {
    const { rows } = buildWiwiRows([
      { first_name: 'א', phone: '0501111111', total_people: 3, confirmed_people: 2, status: 'אישר' },
      { first_name: 'ב', phone: '0502222222', total_people: 3, confirmed_people: 0, status: 'לא מגיע' },
      { first_name: 'ג', phone: '0503333333', total_people: 2, status: 'אישר' },
    ]);
    expect(rows.map(r => r[4])).toEqual([2, '', '']);
  });

  it('skips guests without a phone and reports them', () => {
    const { rows, skipped } = buildWiwiRows(guests);
    expect(rows).toHaveLength(2);
    expect(skipped.map(g => g.first_name)).toEqual(['אין']);
  });

  it('dedupes rows that share a phone, keeping the first', () => {
    const { rows, duplicates } = buildWiwiRows([
      { first_name: 'א', last_name: '', phone: '0501111111' },
      { first_name: 'ב', last_name: '', phone: '+972-50-111-1111' },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0][0]).toBe('א');
    expect(duplicates.map(g => g.first_name)).toEqual(['ב']);
  });
});

describe('buildWiwiWorkbook', () => {
  it('uses the exact WiWi template headers', () => {
    expect(WIWI_HEADERS).toEqual(['שם מלא', 'טלפון', 'קבוצה', 'מוזמנים (לא חובה)', 'צפי הגעה (לא חובה)', 'הערות (לא חובה)']);
  });

  it('writes headers and keeps phone as text (leading zero preserved)', () => {
    const { rows } = buildWiwiRows([{ first_name: 'דנה', last_name: 'כהן', phone: '0501111111', total_people: 2 }]);
    const wb = buildWiwiWorkbook(rows);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1 });
    expect(aoa[0]).toEqual(WIWI_HEADERS);
    expect(aoa[1][1]).toBe('0501111111');
    expect(ws.B2.t).toBe('s');
  });
});
