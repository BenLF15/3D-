import { useEffect, useState, useSyncExternalStore } from 'react';
import { getApiKey, setApiKey } from '../ai/key';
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
  const [key, setKey] = useState('');
  const [hasKey, setHasKey] = useState(!!getApiKey());
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const sync = useSyncStatus();
  const cfg = getSyncConfig();

  useEffect(() => {
    const on = (e: Event) => {
      setOpen((e as CustomEvent<Section>).detail);
      setMsg(null);
      setHasKey(!!getApiKey());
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

  const changed = () => window.dispatchEvent(new Event('hs3d-settings'));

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

          <section id="settings-ai" className="section">
            <h4 className="eyebrow">KI (Claude von Anthropic)</h4>
            <p className="muted">
              Für Grundrisserkennung und Einrichtungsvorschläge. Der Schlüssel wird nur in diesem Browser gespeichert und direkt an die Anthropic-API gesendet. Die Kosten werden über dein
              Anthropic-Konto abgerechnet. Einen Schlüssel bekommst du unter{' '}
              <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">
                console.anthropic.com
              </a>
              .
            </p>
            {hasKey ? (
              <div className="row-actions">
                <span className="pill ok">
                  <Icon name="sparkle" size={14} /> Schlüssel hinterlegt
                </span>
                <button
                  className="btn sm danger"
                  onClick={() => {
                    setApiKey('');
                    setHasKey(false);
                    changed();
                  }}>
                  Entfernen
                </button>
              </div>
            ) : (
              <form
                className="row-actions"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!key.trim()) return;
                  setApiKey(key);
                  setKey('');
                  setHasKey(true);
                  changed();
                }}>
                <input className="text-input" type="password" autoComplete="off" placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} aria-label="Anthropic-API-Schlüssel" />
                <button className="btn primary sm" type="submit" disabled={!key.trim()}>
                  Speichern
                </button>
              </form>
            )}
          </section>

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
            Schlüssel und Token liegen unverschlüsselt im Speicher dieses Browsers. Auf geteilten Geräten nach der Nutzung entfernen.
          </p>
        </div>
      </div>
    </div>
  );
}
