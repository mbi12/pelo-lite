import test from 'node:test';
import assert from 'node:assert/strict';
import { isCachedAttachmentCurrent } from '../public/js/offlineStore.js';

test('replaced flyer media invalidates an older IndexedDB blob', () => {
  const currentFlyer = {
    id: 'att-flyer-official-2026-v2',
    size: 254881,
    url: '/assets/itutor-official-flyer.jpg?v=2'
  };

  assert.equal(
    isCachedAttachmentCurrent(currentFlyer, {
      blob: { size: 166323 },
      sourceUrl: '/assets/itutor-official-flyer.jpg'
    }),
    false
  );

  assert.equal(
    isCachedAttachmentCurrent(currentFlyer, {
      blob: { size: 254881 },
      sourceUrl: '/assets/itutor-official-flyer.jpg?v=2'
    }),
    true
  );
});

test('a changed attachment URL invalidates an equal-sized cached blob', () => {
  assert.equal(
    isCachedAttachmentCurrent(
      { size: 100, url: '/flyer.jpg?v=2' },
      { blob: { size: 100 }, sourceUrl: '/flyer.jpg?v=1' }
    ),
    false
  );
});
