const RELEASE_URL = 'https://api.github.com/repos/mbi12/pelo-lite/releases/latest';
async function appUpdatePlugin() {
  const { registerPlugin } = await import('@capacitor/core');
  return registerPlugin('AppUpdate');
}

// Only explicitly published Android releases with the expected APK are eligible.
export function parseAndroidRelease(release) {
  const match = /^itutor-android-v([1-9]\d*)$/.exec(release?.tag_name || '');
  if (!match || release.draft || release.prerelease) return null;
  const versionCode = Number(match[1]);
  if (!Number.isSafeInteger(versionCode) || versionCode > 2147483647) return null;
  const url = `https://github.com/mbi12/pelo-lite/releases/download/${release.tag_name}/i-tutor.apk`;
  if (!Array.isArray(release.assets) || !release.assets.some(asset => asset.name === 'i-tutor.apk' && asset.browser_download_url === url)) return null;
  return { versionCode };
}

export async function checkForAndroidUpdate() {
  const AppUpdate = await appUpdatePlugin();
  const [installed, response] = await Promise.all([
    AppUpdate.getVersion(),
    fetch(RELEASE_URL, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' })
  ]);
  if (response.status === 404) return { available: false, versionName: installed.versionName };
  if (!response.ok) throw new Error('Could not check for updates. Check your connection and try again.');
  const release = parseAndroidRelease(await response.json());
  if (!release) throw new Error('The latest published release is not a valid Android update.');
  return { available: release.versionCode > installed.versionCode, versionCode: release.versionCode, versionName: installed.versionName };
}

export async function installAndroidUpdate(versionCode) {
  const AppUpdate = await appUpdatePlugin();
  return AppUpdate.install({ versionCode });
}
