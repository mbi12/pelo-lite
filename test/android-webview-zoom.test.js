import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const activity = readFileSync(new URL('../android/app/src/main/java/app/itutor/academy/MainActivity.java', import.meta.url), 'utf8');
const shell = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

test('Android app WebView does not pinch-zoom while the accessible website remains zoomable', () => {
  assert.match(activity, /bridge\.getWebView\(\)/);
  assert.match(activity, /settings\.setSupportZoom\(false\)/);
  assert.match(activity, /settings\.setBuiltInZoomControls\(false\)/);
  assert.match(activity, /settings\.setDisplayZoomControls\(false\)/);
  assert.match(shell, /name="viewport" content="width=device-width, initial-scale=1\.0, viewport-fit=cover"/);
  assert.doesNotMatch(shell, /user-scalable\s*=\s*no|max-scale\s*=\s*1/i);
});
