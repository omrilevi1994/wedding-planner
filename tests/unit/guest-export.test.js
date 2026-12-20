import { describe, it, expect } from 'vitest';
import { pickExportGuests, buildGuestCsv, GUEST_CSV_HEADERS } from '@/lib/guestExport';

const a = { id: 'a', first_name: 'דנה', last_name: 'כהן', status: 'אישר' };
const b = { id: 'b', first_name: 'יוסי', last_name: 'לוי', status: 'ממתין' };
const c = { id: 'c', first_name: 'רון', last_name: '', status: 'לא מגיע' };

describe('pickExportGuests', () => {
  it('exports every selected guest, even ones hidden by the current filter', () => {
    const out = pickExportGuests({
      visibleGuests: [a, b, c],
      filteredGuests: [a],            // filter now shows only a
      selectedIds: new Set(['a', 'b', 'c']),
    });
    expect(out.map(g => g.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps every status when guests are selected', () => {
    const out = pickExportGuests({ visibleGuests: [a, b, c], filteredGuests: [a, b, c], selectedIds: new Set(['b', 'c']) });
    expect(out.map(g => g.id)).toEqual(['b', 'c']);
  });

  it('never exports guests outside the user\'s visible list', () => {
    const out = pickExportGuests({ visibleGuests: [a], filteredGuests: [a], selectedIds: new Set(['a', 'b']) });
    expect(out.map(g => g.id)).toEqual(['a']);
  });

  it('falls back to the filtered list when nothing is selected', () => {
    const out = pickExportGuests({ visibleGuests: [a, b, c], filteredGuests: [b, c], selectedIds: new Set() });
    expect(out.map(g => g.id)).toEqual(['b', 'c']);
  });
});

describe('buildGuestCsv', () => {
  it('writes full columns for every guest, any status, with a BOM-free body', () => {
    const csv = buildGuestCsv([
      { first_name: 'דנה', last_name: 'כהן', phone: '050-1111111', status: 'אישר', total_people: 3, confirmed_people: 2, side: 'כלה', relationship: 'משפחה' },
      { first_name: 'רון', last_name: '', phone: '', status: 'לא מגיע', side: 'חתן' },
    ]);
    const lines = csv.split('\n');
    expect(lines[0]).toBe(GUEST_CSV_HEADERS.map(h => `"${h}"`).join(','));
    expect(lines[1]).toBe('"דנה כהן","050-1111111","אישר","3","2","כלה","משפחה"');
    expect(lines[2]).toBe('"רון","","לא מגיע","1","","חתן",""');
  });

  it('escapes quotes', () => {
    const csv = buildGuestCsv([{ first_name: 'א"ב', last_name: '' }]);
    expect(csv.split('\n')[1].startsWith('"א""ב"')).toBe(true);
  });
});
