import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeMobileHtml } from '../scripts/mobileHtml.mjs';

const activity = readFileSync(new URL('../android/app/src/main/java/app/itutor/academy/MainActivity.java', import.meta.url), 'utf8');
const shell = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

test('Android app disables page pinch zoom without changing website/PWA zoom', () => {
  assert.match(activity, /bridge\.getWebView\(\)/);
  assert.match(activity, /settings\.setSupportZoom\(false\)/);
  assert.match(activity, /settings\.setBuiltInZoomControls\(false\)/);
  assert.match(activity, /settings\.setDisplayZoomControls\(false\)/);

  const androidShell = makeMobileHtml(shell);
  assert.match(androidShell, /name="viewport" content="width=device-width, initial-scale=1\.0, maximum-scale=1\.0, user-scalable=no, viewport-fit=cover"/);
  assert.doesNotMatch(androidShell, /<link rel="manifest"/);

  assert.match(shell, /name="viewport" content="width=device-width, initial-scale=1\.0, viewport-fit=cover"/);
  assert.doesNotMatch(shell, /user-scalable\s*=\s*no|max-scale\s*=\s*1/i);
});

test('Android shell generation fails rather than packaging a zoomable page when the viewport is missing', () => {
  assert.throws(() => makeMobileHtml('<html><head></head></html>'), /must contain a viewport meta tag/);
});
