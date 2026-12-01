const KEY = 'hs3d.anthropicKey';
/** The user's own Anthropic API key, kept only in this browser. */
export function getApiKey(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

export function setApiKey(k: string) {
  try {
    if (k) localStorage.setItem(KEY, k.trim());
    else localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
