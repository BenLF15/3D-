import { useEffect, useState, useSyncExternalStore } from 'react';
import { MODEL_LABEL, MODEL_SIZE, deleteModel, isModelDownloaded, loadModel, modelEnabled, setModelEnabled, webgpuSupported } from '../ai/llm';
import { connectSync, disconnectSync, getSyncConfig, getSyncStatus, subscribeSync, syncNow } from '../sync/gist';
import { useTheme, type Theme } from '../theme';
import { Icon } from './Icon';

type Section = 'ai' | 'sync' | 'general';

/** Opens the settings dialog from anywhere. */
export function openSettings(section: Section = 'general') {
  window.dispatchEvent(new CustomEvent('hs3d-open-settings', { detail: section }));
}

export function useSyncStatus() {
  return useSyncExternalStore(subscribeSync, getSyncStatus);
}

function since(ts?: number) {
  if (!ts) return 'noch nie';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'gerade eben';
  if (s < 3600) return `vor ${Math.floor(s / 60)} Min.`;
  return new Date(ts).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
}

export function SettingsDialog() {
  const [open, setOpen] = useState<Section | null>(null);
  const { theme, setTheme } = useTheme();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const sync = useSyncStatus();
  const cfg = getSyncConfig();

  useEffect(() => {
    const on = (e: Event) => {
      setOpen((e as CustomEvent<Section>).detail);
      setMsg(null);
    };
    window.addEventListener('hs3d-open-settings', on);
    return () => window.removeEventListener('hs3d-open-settings', on);
  }, []);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('keydown', esc);
    document.getElementById(`settings-${open}`)?.scrollIntoView({ block: 'start' });
    return () => window.removeEventListener('keydown', esc);
  }, [open]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && setOpen(null)}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="modal-head">
          <h2 id="settings-title">Einstellungen</h2>
          <button className="btn ghost icon" aria-label="Schließen" onClick={() => setOpen(null)}>
            <Icon name="close" />
          </button>
        </div>
        <div className="modal-body">
          <section id="settings-general" className="section">
            <h4 className="eyebrow">Darstellung</h4>
            <div className="field">
              <span>Design</span>
              <div className="segmented">
                {(
                  [
                    ['system', 'System'],
                    ['light', 'Hell'],
                    ['dark', 'Dunkel'],
                  ] as [Theme, string][]
                ).map(([t, l]) => (
                  <button key={t} aria-pressed={theme === t} onClick={() => setTheme(t)}>
                    {l}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <LocalModelSection />

          <section id="settings-sync" className="section">
            <h4 className="eyebrow">Synchronisierung zwischen Geräten</h4>
            <p className="muted">
              Projekte werden in einem privaten GitHub-Gist in deinem Konto gespeichert und auf allen Geräten abgeglichen, auf denen du denselben Token einträgst. Lege dafür unter{' '}
              <a href="https://github.com/settings/tokens/new?scopes=gist&description=HomeStudio%203D" target="_blank" rel="noreferrer">
                github.com/settings/tokens
              </a>{' '}
              einen Token mit dem Recht „gist“ an. Bei gleichzeitigen Änderungen gewinnt die neuere.
            </p>
            {cfg ? (
              <>
                <div className="field">
                  <span>Verbunden als</span>
                  <b>{cfg.login ?? 'GitHub'}</b>
                </div>
                <div className="field">
                  <span>Status</span>
                  <span className="muted">
                    {sync.state === 'syncing'
                      ? 'Synchronisiert …'
                      : sync.state === 'error'
                        ? sync.message
                        : `Zuletzt ${since(sync.state === 'idle' ? (sync.lastSync ?? cfg.lastSync) : cfg.lastSync)}`}
                  </span>
                </div>
                <div className="row-actions">
                  <button
                    className="btn sm primary"
                    disabled={sync.state === 'syncing'}
                    onClick={async () => {
                      setMsg(null);
                      try {
                        const r = await syncNow();
                        setMsg(`Fertig: ${r.pulled.length} geladen, ${r.pushed} hochgeladen, ${r.removed.length} entfernt.`);
                      } catch (e) {
                        setMsg(e instanceof Error ? e.message : String(e));
                      }
                    }}>
                    <Icon name="redo" size={16} /> Jetzt synchronisieren
                  </button>
                  <button className="btn sm danger" onClick={() => (disconnectSync(), setMsg('Getrennt. Die Projekte bleiben auf diesem Gerät.'))}>
                    Trennen
                  </button>
                </div>
              </>
            ) : (
              <form
                className="row-actions"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!token.trim()) return;
                  setBusy(true);
                  setMsg(null);
                  try {
                    await connectSync(token.trim());
                    setToken('');
                    const r = await syncNow();
                    setMsg(`Verbunden. ${r.pulled.length} Projekte geladen, ${r.pushed} hochgeladen.`);
                  } catch (err) {
                    setMsg(err instanceof Error ? err.message : String(err));
                  } finally {
                    setBusy(false);
                  }
                }}>
                <input className="text-input" type="password" autoComplete="off" placeholder="ghp_… oder github_pat_…" value={token} onChange={(e) => setToken(e.target.value)} aria-label="GitHub-Token" />
                <button className="btn primary sm" type="submit" disabled={!token.trim() || busy}>
                  {busy ? 'Verbinde …' : 'Verbinden'}
                </button>
              </form>
            )}
            {msg && (
              <p className="muted" role="status" style={{ marginTop: 10 }}>
                {msg}
              </p>
            )}
          </section>
          <p className="muted" style={{ fontSize: 12 }}>
            Der GitHub-Token liegt unverschlüsselt im Speicher dieses Browsers. Auf geteilten Geräten nach der Nutzung entfernen.
          </p>
        </div>
      </div>
    </div>
  );
}

/** Optional in-browser language model: on/off, download, delete. */
function LocalModelSection() {
  const [on, setOn] = useState(modelEnabled);
  const [state, setState] = useState<'unknown' | 'missing' | 'ready'>('unknown');
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const supported = webgpuSupported();

  useEffect(() => {
    if (!supported) return;
    let live = true;
    isModelDownloaded().then((ok) => live && setState(ok ? 'ready' : 'missing'));
    return () => {
      live = false;
    };
  }, [supported]);

  const download = async () => {
    setBusy('Wird geladen …');
    try {
      await loadModel((p) => setProgress(p.progress));
      setState('ready');
      setBusy('Bereit.');
    } catch (e) {
      setBusy(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
    }
  };

  return (
    <section id="settings-ai" className="section">
      <h4 className="eyebrow">KI-Modell im Browser (optional)</h4>
      <p className="muted">
        Grundrisserkennung und Einrichten funktionieren immer, kostenlos und offline. Zusätzlich kann ein freies Sprachmodell ({MODEL_LABEL}) direkt auf deinem Gerät laufen. Es versteht freie Beschreibungen und Wünsche besser.
        Einmaliger Download {MODEL_SIZE}, danach offline. Es werden keine Daten gesendet.
      </p>
      {!supported ? (
        <p className="muted">Dieser Browser unterstützt kein WebGPU. Auf dem iPad ab iPadOS 26 in Safari, am Computer in Chrome oder Edge.</p>
      ) : (
        <>
          <div className="field">
            <span>Modell verwenden</span>
            <button
              className="switch"
              role="switch"
              aria-checked={on}
              aria-label="KI-Modell verwenden"
              onClick={() => {
                setModelEnabled(!on);
                setOn(!on);
              }}
            />
          </div>
          <div className="field">
            <span>Status</span>
            <span className="muted">{state === 'ready' ? 'Heruntergeladen' : state === 'missing' ? 'Nicht heruntergeladen' : '…'}</span>
          </div>
          <div className="row-actions">
            {state !== 'ready' && (
              <button className="btn sm primary" onClick={download} disabled={progress !== null}>
                <Icon name="download" size={16} /> Jetzt herunterladen ({MODEL_SIZE})
              </button>
            )}
            {state === 'ready' && (
              <button
                className="btn sm danger"
                onClick={async () => {
                  await deleteModel();
                  setState('missing');
                  setBusy('Modell gelöscht.');
                }}>
                <Icon name="trash" size={16} /> Modell löschen
              </button>
            )}
          </div>
          {progress !== null && <progress max={1} value={progress} style={{ width: '100%', marginTop: 10 }} />}
          {busy && (
            <p className="muted" role="status" style={{ marginTop: 8 }}>
              {busy}
            </p>
          )}
        </>
      )}
    </section>
  );
}
