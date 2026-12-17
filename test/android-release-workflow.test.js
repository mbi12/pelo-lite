import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('public Android releases must be non-debuggable and signed by the stable key', () => {
  const workflow = readFileSync(new URL('../.github/workflows/android-apk.yml', import.meta.url), 'utf8');
  const gradle = readFileSync(new URL('../android/app/build.gradle', import.meta.url), 'utf8');
  assert.match(workflow, /gradlew assembleRelease/);
  assert.doesNotMatch(workflow, /gradlew assembleDebug/);
  assert.match(workflow, /application-debuggable/);
  assert.match(workflow, /APK signing certificate does not match/);
  assert.match(workflow, /apksigner.*verify --verbose --print-certs/);
  assert.match(workflow, /app\/build\/outputs\/apk\/release\/app-release\.apk/);
  assert.match(workflow, /if: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.publish \}\}/);
  assert.match(workflow, /gh release create[\s\S]*?--draft/);
  assert.match(workflow, /gh release upload "\$RELEASE_TAG" i-tutor\.apk/);
  assert.match(workflow, /gh release edit "\$RELEASE_TAG" --draft=false --latest/);
  assert.match(gradle, /release\s*\{\s*\/\/ Publicly distributed APKs must never be debuggable\.\s*debuggable false/);
});
