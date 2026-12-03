import { flushSave } from './model/store';

/**
 * Home-screen apps (iPad/iPhone) often keep running an old copy of the page for days.
 * When the app starts or comes back to the foreground, ask the server for the current
 * build; if it differs, save and reload with a cache-busting URL.
 */
const BASE = import.meta.env.BASE_URL;

function currentBuild(): string | null {
  const s = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]');
  return s ? s.src.split('/assets/')[1] : null;
}

async function check() {
  const mine = currentBuild();
  if (!mine) return; // dev server
  try {
    const r = await fetch(`${BASE}index.html?check=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return;
    const m = (await r.text()).match(/\/assets\/(index-[^"']+\.js)/);
    const latest = m?.[1];
    if (!latest || latest === mine) return;
    const url = new URL(location.href);
    if (url.searchParams.get('v') === latest) return; // already tried: avoid a reload loop
    flushSave();
    url.searchParams.set('v', latest);
    location.replace(url.toString());
  } catch {
    /* offline */
  }
}

export function watchForUpdates() {
  void check();
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (Date.now() - hiddenAt > 5000) void check();
  });
}
