import test from 'node:test';
import assert from 'node:assert/strict';
import { getBotswanaContactNumbers } from '../public/js/contactUtils.js';

test('contact actions expose each Botswana number once in local and international formats', () => {
  assert.deepEqual(
    getBotswanaContactNumbers({
      phone: '74 465 610 · 71 749 829',
      whatsapp: '+267 74 465 610 · +267 71 749 829'
    }),
    [
      { local: '74465610', display: '74 465 610', e164: '+26774465610', whatsapp: '26774465610' },
      { local: '71749829', display: '71 749 829', e164: '+26771749829', whatsapp: '26771749829' }
    ]
  );
});

test('contact actions ignore incomplete values', () => {
  assert.deepEqual(getBotswanaContactNumbers({ phone: 'Call us soon' }), []);
});
