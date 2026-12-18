// Read-only browser audit against local, synthetic accounts. No production API is contacted.
import { createApp } from '../server.js';
import { chromium } from 'playwright-core';
import axe from 'axe-core';

const server = await new Promise(resolve => {
  const instance = createApp().listen(0, '127.0.0.1', () => resolve(instance));
});
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  args: ['--no-sandbox'], headless: true
});
const scenarios = [
  ['admin-itutor', 'admin', ['overview', 'progress', 'subjects', 'admissions', 'assignments', 'messages', 'timetable', 'toolkit', 'broadcasts', 'tuition', 'account']],
  ['tch-naledi', 'teacher', ['overview', 'subjects', 'assignments', 'messages', 'account']],
  ['stu-thabo', 'student', ['overview', 'progress', 'assignments', 'messages', 'account']],
  ['par-grace', 'parent', ['overview', 'progress', 'assignments', 'messages', 'account']],
  ['admin-itutor', 'admin', ['overview', 'subjects', 'messages', 'account'], 'night']
];
const findings = new Map();
let screens = 0;
try {
  for (const [id, role, views, theme = 'light'] of scenarios) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    await context.addInitScript(({ userId, theme }) => {
      localStorage.setItem('itutor_secure_session_v1', 'local-browser-test-only');
      localStorage.setItem('itutor_session_v4', JSON.stringify({ currentUserId: userId, theme, simulateOffline: true }));
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    }, { userId: id, theme });
    await context.route('**/api/**', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Offline test"}' }));
    const page = await context.newPage();
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.locator('#btn-open-mobile-drawer').waitFor({ state: 'visible', timeout: 20000 });
    for (const view of views) {
      await page.locator('#btn-open-mobile-drawer').click();
      const drawer = page.locator('#mobile-drawer-panel');
      const target = drawer.locator(`[data-nav="${view}"]`).first();
      const isInClosedMore = await target.evaluate(el => Boolean(el.closest('details:not([open])')));
      if (isInClosedMore) await drawer.locator('[data-more-navigation] > summary').click();
      await target.click();
      await page.locator('.stage-body').waitFor({ state: 'visible' });
      const actualTheme = await page.locator('html').getAttribute('data-theme');
      if (actualTheme !== theme) throw new Error(`Expected ${theme} theme, got ${actualTheme}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      if (overflow) throw new Error(`Horizontal page overflow: ${role}/${view}/${theme}`);
      if (role === 'admin' && view === 'subjects') {
        const trigger = page.locator('#admin-assign-teacher-select + .itutor-select-wrap .itutor-select-trigger');
        await page.locator('#admin-assign-teacher-select').evaluate(select => {
          const option = document.createElement('option');
          option.textContent = 'Disabled audit option';
          option.disabled = true;
          select.appendChild(option);
        });
        await trigger.focus();
        await page.keyboard.press('Enter');
        const listbox = page.locator('.itutor-floating-popover[role=listbox]');
        await listbox.waitFor({ state: 'visible' });
        if (!await listbox.getByRole('option', { name: 'Disabled audit option' }).isDisabled()) throw new Error('Disabled dropdown option can be selected');
        if (!await listbox.locator(':focus[role=option]').count()) throw new Error('Dropdown did not focus an option');
        await page.keyboard.press('ArrowDown');
        if (!await listbox.locator(':focus[role=option]').count()) throw new Error('Dropdown arrow navigation lost focus');
        await page.keyboard.press('Escape');
        if (!await trigger.evaluate(el => el === document.activeElement)) throw new Error('Dropdown did not restore focus on Escape');
      }
      if (role === 'admin' && view === 'assignments' && theme === 'light') {
        await page.locator('#toggle-assign-creator').click();
        const date = page.locator('#upsert-assign-form [name=due_date]');
        await date.focus();
        await page.keyboard.press('Enter');
        const calendar = page.getByRole('dialog', { name: 'Choose date' });
        await calendar.waitFor({ state: 'visible' });
        if (!await calendar.locator(':focus').count()) throw new Error('Calendar did not receive keyboard focus');
        await page.keyboard.press('Escape');
        if (!await date.evaluate(el => el === document.activeElement)) throw new Error('Calendar did not restore focus');
        await page.locator('#toggle-assign-creator').click();
      }
      await page.addScriptTag({ content: axe.source });
      const results = await page.evaluate(() => window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }));
      screens++;
      for (const violation of results.violations) {
        const key = `${violation.id}:${violation.impact}`;
        const entry = findings.get(key) || { id: violation.id, impact: violation.impact, screens: 0, count: 0, samples: [] };
        entry.screens++; entry.count += violation.nodes.length;
        for (const node of violation.nodes.slice(0, 2)) {
          if (entry.samples.length < 4) entry.samples.push(`${role}/${view}/${theme}: ${node.target.join(' ')} ${node.any.map(check => check.message).join(' ')}`);
        }
        findings.set(key, entry);
      }
      if (view === 'messages') {
        if (await page.locator('.messages-compose-btn, #toggle-group-creator').count()) {
          throw new Error(`Legacy Messages compose controls should stay removed: ${role}/${theme}`);
        }
        const newChatButton = page.locator('.messages-new-chat-btn');
        if (await newChatButton.count() !== 1) throw new Error(`New chat button is missing: ${role}/${theme}`);
        await newChatButton.click();
        const searchFocused = await page.locator('#people-directory-search').evaluate(input => input === document.activeElement);
        if (!searchFocused) throw new Error(`New chat button did not focus the People search: ${role}/${theme}`);
        const newChatLayout = await page.evaluate(() => {
          const button = document.querySelector('.messages-new-chat-btn')?.getBoundingClientRect();
          const dockElement = document.querySelector('.mobile-tabbar');
          const dockVisible = Boolean(dockElement && getComputedStyle(dockElement).display !== 'none');
          const dock = dockVisible ? dockElement.getBoundingClientRect() : null;
          return {
            buttonFits: Boolean(button && button.left >= 0 && button.right <= innerWidth + 1 && button.top >= 0 && button.bottom <= innerHeight + 1),
            buttonAboveDock: !dockVisible || Boolean(button && dock && button.bottom <= dock.top + 1),
            overflow: document.documentElement.scrollWidth > innerWidth + 1
          };
        });
        if (!newChatLayout.buttonFits) throw new Error(`New chat button falls outside the viewport: ${role}/${theme}`);
        if (!newChatLayout.buttonAboveDock) throw new Error(`New chat button overlaps the mobile dock: ${role}/${theme}`);
        if (newChatLayout.overflow) throw new Error(`New chat button causes horizontal overflow: ${role}/${theme}`);
        const firstPerson = page.locator('[data-chat-person]').first();
        if (await firstPerson.count()) {
          await firstPerson.click();
          await page.locator('.main-stage.is-thread-open').waitFor({ state: 'visible' });
          const threadLayout = await page.evaluate(() => {
            const composer = document.querySelector('.chat-composer-bar')?.getBoundingClientRect();
            const dockElement = document.querySelector('.mobile-tabbar');
            const dockVisible = Boolean(dockElement && getComputedStyle(dockElement).display !== 'none');
            const dock = dockVisible ? dockElement.getBoundingClientRect() : null;
            return {
              overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
              dockVisible,
              composerFits: Boolean(composer && composer.top >= 0 && composer.bottom <= window.innerHeight + 1),
              composerAboveDock: !dockVisible || Boolean(composer && dock && composer.bottom <= dock.top + 1)
            };
          });
          if (threadLayout.overflow) throw new Error(`Horizontal thread overflow: ${role}/${theme}`);
          if (!threadLayout.composerFits) throw new Error(`Message composer falls outside viewport: ${role}/${theme}`);
          if (!threadLayout.composerAboveDock) throw new Error(`Message composer overlaps the mobile dock: ${role}/${theme}`);
          const threadResults = await page.evaluate(() => window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }));
          screens++;
          for (const violation of threadResults.violations) {
            const key = `${violation.id}:${violation.impact}`;
            const entry = findings.get(key) || { id: violation.id, impact: violation.impact, screens: 0, count: 0, samples: [] };
            entry.screens++; entry.count += violation.nodes.length;
            for (const node of violation.nodes.slice(0, 2)) {
              if (entry.samples.length < 4) entry.samples.push(`${role}/messages-thread/${theme}: ${node.target.join(' ')} ${node.any.map(check => check.message).join(' ')}`);
            }
            findings.set(key, entry);
          }
          await page.locator('#mobile-chat-back-btn').click();
          await page.locator('.people-directory-heading').waitFor({ state: 'visible' });
        }
      }
    }
    await context.close();
  }
  console.log(`Audited ${screens} mobile screens with synthetic accounts; no production data used.`);
  for (const item of [...findings.values()].sort((a, b) => b.count - a.count)) {
    console.log(`::warning::${item.id} (${item.impact}) ${item.count} elements across ${item.screens} screens. ${item.samples.join(' | ')}`);
  }
  if (!findings.size) console.log('No automated WCAG A/AA violations detected in sampled screens.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
