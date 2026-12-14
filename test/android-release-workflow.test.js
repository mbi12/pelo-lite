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
  assert.match(gradle, /release\s*\{\s*\/\/ Publicly distributed APKs must never be debuggable\.\s*debuggable false/);
});

test('test APK releases use only successful same-branch builds and cannot become latest updates', () => {
  const workflow = readFileSync(new URL('../.github/workflows/android-test-release.yml', import.meta.url), 'utf8');
  assert.match(workflow, /\.conclusion == "success" and \.head_branch == \$branch/);
  assert.match(workflow, /actions\/download-artifact@v4/);
  assert.match(workflow, /itutor-android-test-v\$\{VERSION\}/);
  assert.match(workflow, /--prerelease --latest=false/);
});
