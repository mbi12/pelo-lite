const RELEASE_URL = 'https://api.github.com/repos/mbi12/pelo-lite/releases/latest';
// A Capacitor plugin is a Proxy whose "then" property looks like a callable
// plugin method. Returning the proxy directly from an async function makes
// Promise resolution treat it as a thenable and can hang forever. Box it.
export async function loadAndroidUpdatePlugin(loadCore = () => import('@capacitor/core')) {
  const { registerPlugin } = await loadCore();
  return { plugin: registerPlugin('AppUpdate') };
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

export async function checkForAndroidUpdate({
  loadPlugin = loadAndroidUpdatePlugin,
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000
} = {}) {
  const controller = new AbortController();
  let timeout;
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => {
      controller.abort();
      reject(new Error('Checking for updates timed out. Check your connection and try again.'));
    }, timeoutMs);
  });
  try {
    // Bound the entire operation, including the native bridge and response body,
    // not just the network fetch. Nothing can leave the UI checking forever.
    return await Promise.race([deadline, (async () => {
      const { plugin } = await loadPlugin();
      const [installed, response] = await Promise.all([
        plugin.getVersion(),
        fetchImpl(RELEASE_URL, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', signal: controller.signal })
      ]);
      if (response.status === 404) return { available: false, versionName: installed.versionName };
      if (!response.ok) throw new Error('Could not check for updates. Check your connection and try again.');
      let releaseData;
      try {
        releaseData = await response.json();
      } catch {
        throw new Error('Could not read update information. Check your connection and try again.');
      }
      const release = parseAndroidRelease(releaseData);
      if (!release) throw new Error('The latest published release is not a valid Android update.');
      return { available: release.versionCode > installed.versionCode, versionCode: release.versionCode, versionName: installed.versionName };
    })()]);
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('Checking for updates timed out. Check your connection and try again.');
    if (error instanceof TypeError) throw new Error('Could not check for updates. Check your connection and try again.');
    throw error;
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

export async function installAndroidUpdate(versionCode, onProgress = () => {}, loadPlugin = loadAndroidUpdatePlugin) {
  const { plugin } = await loadPlugin();
  let listener;
  try {
    // Register before starting the download so the first event is not missed.
    try {
      listener = await plugin.addListener('downloadProgress', (progress) => {
        if (progress?.versionCode === versionCode) onProgress(progress);
      });
    } catch { /* Older native versions can still install without a progress bar. */ }
    return await plugin.install({ versionCode });
  } finally {
    try { await listener?.remove(); } catch { /* Do not hide the install result. */ }
  }
}
