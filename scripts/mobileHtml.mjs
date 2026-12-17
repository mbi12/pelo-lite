const ANDROID_VIEWPORT = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover';
const VIEWPORT_TAG = /<meta name="viewport" content="[^"]*"\s*\/?>/i;

/** Build the APK's HTML shell without changing the zoomable website/PWA shell. */
export function makeMobileHtml(html) {
  if (!VIEWPORT_TAG.test(html)) {
    throw new Error('The mobile HTML shell must contain a viewport meta tag.');
  }

  return html
    .replace(/\s*<link rel="manifest"[^>]*>/, '')
    .replace(VIEWPORT_TAG, `<meta name="viewport" content="${ANDROID_VIEWPORT}" />`)
    .replace(/\/js\/app\.js\?v=\d+/, '/js/app.js')
    .replace(/\/css\/styles\.css\?v=\d+/, '/css/styles.css');
}
