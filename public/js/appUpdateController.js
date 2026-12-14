// Keep update progress independent of the account page DOM: the app can redraw
// that page while a network check or Android settings screen is still open.
export function createAndroidUpdateController({ check, install, onChange = () => {} }) {
  const state = {
    status: 'Check for a newer version of i-tutor.',
    availableVersion: null,
    checking: false,
    installing: false
  };
  const notify = () => onChange(state);

  async function checkNow() {
    if (state.checking || state.installing) return;
    state.checking = true;
    state.availableVersion = null;
    state.status = 'Checking for updates…';
    notify();
    try {
      const result = await check();
      state.availableVersion = result.available ? result.versionCode : null;
      state.status = result.available
        ? `A new version is available (version ${result.versionCode}).`
        : `You have the latest published version (${result.versionName}).`;
    } catch (error) {
      state.status = error?.message || 'Could not check for updates.';
    } finally {
      state.checking = false;
      notify();
    }
  }

  async function installNow() {
    if (!state.availableVersion || state.checking || state.installing) return;
    state.installing = true;
    state.status = 'Preparing your update…';
    notify();
    try {
      const result = await install(state.availableVersion);
      state.status = result.permissionRequired
        ? 'Allow i-tutor to install apps in Android settings, then return here and tap Download and install update again.'
        : 'Confirm the update in the Android installer. Do not uninstall i-tutor.';
    } catch (error) {
      state.status = error?.message || 'Could not install the update.';
    } finally {
      state.installing = false;
      notify();
    }
  }
  return { state, checkNow, installNow };
}
