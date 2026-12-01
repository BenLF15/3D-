import { useEffect, useState } from 'react';
import { Home } from './components/Home';
import { Editor } from './components/Editor';
import { useTheme } from './theme';

/** Minimal hash router: "#/" → archive, "#/p/<id>" → editor. Works on any static host. */
function useRoute() {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const m = hash.match(/^#\/p\/([\w-]+)/);
  return m ? { page: 'editor' as const, id: m[1] } : { page: 'home' as const };
}

export function App() {
  const route = useRoute();
  useTheme();
  return route.page === 'editor' ? <Editor key={route.id} id={route.id} /> : <Home />;
}
