import { StrictMode, Suspense, lazy, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Upload as UploadIcon } from 'lucide-react';
import { UiProvider } from '@/ui';
import { initials } from '@/utils/format';
import '@/styles/tokens.css';
import '@/styles/app.css';
import './site.css';
import { SessionProvider, SteamButton, useSession } from './session';
import { MODE } from './api';
import { Home } from './pages/Home';
// Páginas com gráficos e tabelas grandes carregam sob demanda (a página inicial fica leve).
const UploadPage = lazy(() => import('./pages/Upload').then((m) => ({ default: m.UploadPage })));
const MatchPage = lazy(() => import('./pages/Match').then((m) => ({ default: m.MatchPage })));
const PlayerPage = lazy(() => import('./pages/Player').then((m) => ({ default: m.PlayerPage })));
const RankingPage = lazy(() => import('./pages/Ranking').then((m) => ({ default: m.RankingPage })));
const MapsPage = lazy(() => import('./pages/Maps').then((m) => ({ default: m.MapsPage })));
const PrivacyPage = lazy(() => import('./pages/Privacy').then((m) => ({ default: m.PrivacyPage })));

function Logo() {
  return (
    <Link to="/" className="brand">
      <div className="brand-mark" aria-hidden>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round"><circle cx="12" cy="12" r="6.5" /><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5" /></svg>
      </div>
      <div><div className="brand-name">CS2 Companion</div><div className="brand-sub">análise de partidas</div></div>
    </Link>
  );
}

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]); // chaves: scrollTo devolve Promise em navegadores novos
  return null;
}

function Shell() {
  const { user, loaded } = useSession();
  return (
    <div className="site">
      <ScrollTop />
      <header className="site-top">
        <Logo />
        <nav className="site-nav" aria-label="Principal">
          <NavLink to="/" end>Início</NavLink>
          <NavLink to="/enviar">Enviar demo</NavLink>
          <NavLink to="/ranking">Ranking</NavLink>
          <NavLink to="/mapas">Mapas</NavLink>
        </nav>
        <div style={{ marginLeft: 'auto' }} className="row nowrap">
          <Link to="/enviar" className="btn primary sm"><UploadIcon size={14} />Enviar demo</Link>
          {!loaded ? null : user ? (
            <Link to={`/jogador/${user.steamid}`} className="user-chip" title={MODE === 'local' ? 'Meu desempenho' : 'Meu perfil'}>
              {user.avatar ? <img src={user.avatar} alt="" /> : <span className="avatar">{initials(user.name)}</span>}
              <span className="ellipsis" style={{ maxWidth: 140 }}>{user.name}</span>
            </Link>
          ) : MODE === 'local' ? null : <SteamButton label="Entrar" />}
        </div>
      </header>
      <main className="site-main">
        <Suspense fallback={<div className="muted small">Carregando…</div>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/enviar" element={<UploadPage />} />
          <Route path="/partida/:id" element={<MatchPage />} />
          <Route path="/jogador/:steamid" element={<PlayerPage />} />
          <Route path="/ranking" element={<RankingPage />} />
          <Route path="/mapas" element={<MapsPage />} />
          <Route path="/privacidade" element={<PrivacyPage />} />
          <Route path="*" element={<div className="empty"><h4>Página não encontrada</h4><Link to="/" className="btn">Voltar ao início</Link></div>} />
        </Routes>
        </Suspense>
      </main>
      <footer className="site-foot">
        <div className="inner">
          <span>CS2 Companion · open source (MIT) · não afiliado à Valve. Counter-Strike é marca da Valve Corporation.</span>
          <span className="row">
            <Link to="/privacidade">Privacidade</Link>
            <a href="https://github.com/otavio-bo/cs2-companion" target="_blank" rel="noreferrer">GitHub</a>
            <a href="https://github.com/otavio-bo/cs2-companion/releases/latest" target="_blank" rel="noreferrer">App para Windows</a>
          </span>
        </div>
      </footer>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UiProvider>
      <SessionProvider>
        {MODE === 'local' ? <HashRouter><Shell /></HashRouter> : <BrowserRouter><Shell /></BrowserRouter>}
      </SessionProvider>
    </UiProvider>
  </StrictMode>,
);
