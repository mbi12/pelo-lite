import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nearestLiquidTab } from '../public/js/liquidDock.js';

test('nearest liquid dock tab follows the finger and clamps naturally', () => {
  const items = [30, 100, 170, 240].map(centerX => ({ centerX }));
  assert.equal(nearestLiquidTab(items, -40), 0);
  assert.equal(nearestLiquidTab(items, 82), 1);
  assert.equal(nearestLiquidTab(items, 139), 2);
  assert.equal(nearestLiquidTab(items, 999), 3);
});

test('Liquid dock stays offline-ready, accessible and reduced-motion aware', () => {
  const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  const dock = readFileSync(new URL('../public/js/liquidDock.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.match(app, /enhanceLiquidTabbar\(rootEl\.querySelector\('\.mobile-tabbar'\)\)/);
  assert.match(app, /aria-label="Mobile bottom navigation"/);
  assert.match(dock, /prefers-reduced-motion/);
  assert.match(dock, /aria-hidden', 'true'/);
  assert.match(dock, /suppressNativeButton/);
  assert.match(css, /liquid-tab-lens/);
  assert.match(css, /@media \(max-width: 920px\) and \(prefers-reduced-motion: reduce\)/);
  assert.match(sw, /'\/js\/liquidDock\.js'/);
});
