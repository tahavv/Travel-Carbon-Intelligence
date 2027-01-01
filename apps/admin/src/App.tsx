import { useEffect, useState } from 'react';
import {
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router';
import { api } from './api';
import { Calculate } from './pages/Calculate';
import { Compare } from './pages/Compare';
import { Login } from './pages/Login';
import { Releases } from './pages/Releases';
import { Review } from './pages/Review';
import { RunPipeline } from './pages/RunPipeline';
import { Runs } from './pages/Runs';
import { Settings } from './pages/Settings';
import { SourceDetail } from './pages/SourceDetail';
import { Sources } from './pages/Sources';

interface Me {
  id: string;
  email: string;
  display_name: string;
}

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [checked, setChecked] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();

  useEffect(() => {
    if (loc.pathname === '/login') return setChecked(true);
    api<Me>('GET', '/admin/auth/me')
      .then(setMe)
      .catch(() => undefined)
      .finally(() => setChecked(true));
  }, [loc.pathname === '/login']);

  if (loc.pathname === '/login')
    return (
      <Login
        onDone={(m) => {
          setMe(m);
          nav('/sources');
        }}
      />
    );
  if (!checked) return <main>Loading…</main>;
  if (!me) return <Navigate to="/login" replace />;

  const logout = async () => {
    await api('POST', '/admin/auth/logout');
    setMe(null);
    nav('/login');
  };
  return (
    <>
      <header className="top">
        <b>Pipeline console</b>
        {[
          ['sources', 'Sources'],
          ['runs', 'Runs'],
          ['releases', 'Releases'],
          ['calculate', 'Calculation test'],
          ['settings', 'Settings'],
        ].map(([p, l]) => (
          <NavLink
            key={p}
            to={`/${p}`}
            className={({ isActive }) => (isActive ? 'active' : '')}
          >
            {l}
          </NavLink>
        ))}
        <span className="grow" />
        <span>{me.display_name}</span>
        <button
          type="button"
          className="secondary"
          style={{ color: '#fff', borderColor: '#fff' }}
          onClick={logout}
        >
          Log out
        </button>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Navigate to="/sources" replace />} />
          <Route path="/sources" element={<Sources />} />
          <Route path="/sources/:id" element={<SourceDetail />} />
          <Route path="/runs" element={<Runs />} />
          <Route path="/runs/:id" element={<RunPipeline />} />
          <Route path="/runs/:id/review" element={<Review />} />
          <Route path="/compare" element={<Compare />} />
          <Route path="/calculate" element={<Calculate />} />
          <Route path="/releases" element={<Releases />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<p>Not found.</p>} />
        </Routes>
      </main>
    </>
  );
}
