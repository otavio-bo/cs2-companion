import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FolderOpen, Gamepad2, Play, RefreshCw, Star } from 'lucide-react';
import { openUrl, revealItemInDir } from '@tauri-apps/plugin-opener';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Alert, Async, Button, Card, Empty, PageHeader, SearchInput, useAction } from '@/ui';
import { timeAgo } from '@/utils/format';

const LAUNCHER: Record<string, string> = { steam: 'Steam', epic: 'Epic Games', battlenet: 'Battle.net', riot: 'Riot', other: 'Outro' };

export default function Games() {
  const [q, setQ] = useState('');
  const { state, reload } = useAsync(() => api.games(), []);
  const { busy, run } = useAction();
  const nav = useNavigate();
  const scan = () => run('scan', () => api.gamesScan(), (n) => `${n} jogo(s) encontrado(s)`).then(reload);
  return (
    <div className="page">
      <PageHeader eyebrow="Sistema" title="Gaming Hub" desc="Jogos instalados detectados nas bibliotecas da Steam e da Epic, com perfis de desempenho por jogo."
        actions={<Button variant="primary" icon={<RefreshCw size={15} />} loading={busy === 'scan'} onClick={scan}>Procurar jogos</Button>} />
      <div style={{ maxWidth: 380 }}><SearchInput value={q} onChange={setQ} placeholder="Filtrar jogos…" /></div>
      <Async state={state} reload={reload}>
        {(games) => {
          const list = games.filter((g) => g.name.toLowerCase().includes(q.toLowerCase()));
          return games.filter((g) => g.installPath).length === 0 ? (
            <Card><Empty icon={<Gamepad2 size={22} />} title="Nenhum jogo detectado ainda" action={<Button variant="primary" loading={busy === 'scan'} onClick={scan}>Procurar agora</Button>}>A busca lê os manifestos locais da Steam e da Epic. Nenhum dado sai do computador.</Empty></Card>
          ) : (
            <div className="grid g-auto">
              {list.map((g) => (
                <Card key={g.id} className={g.firstClass ? 'accent' : ''}
                  title={<span className="row nowrap">{g.name}{g.firstClass ? <span className="chip">módulo dedicado</span> : null}</span>}
                  sub={`${LAUNCHER[g.launcher] ?? g.launcher}${g.lastSeenAt ? ` · visto ${timeAgo(g.lastSeenAt)}` : ''}`}
                  right={<Button size="sm" iconOnly variant="ghost" aria-label="Favoritar" icon={<Star size={14} fill={g.favorite ? '#ff5722' : 'none'} color={g.favorite ? '#ff5722' : undefined} />} onClick={async () => { await api.toggleFavorite('game', g.id); reload(); }} />}>
                  <div className="row small muted" style={{ marginBottom: 12 }}>
                    <span>{g.profiles} perfil(is)</span><span>·</span><span>{g.benchmarks} medição(ões)</span>
                  </div>
                  <div className="row">
                    {g.launcher === 'steam' && g.launcherAppId && <Button size="sm" icon={<Play size={13} />} onClick={() => openUrl(`steam://rungameid/${g.launcherAppId}`)}>Jogar</Button>}
                    {g.installPath && <Button size="sm" icon={<FolderOpen size={13} />} onClick={() => revealItemInDir(g.installPath!).catch(() => {})}>Pasta</Button>}
                    <Button size="sm" onClick={() => nav('/optimizer')}>Perfis</Button>
                  </div>
                </Card>
              ))}
            </div>
          );
        }}
      </Async>
      <Alert tone="info">Perfis de desempenho podem ser associados a um jogo em Desempenho → Perfis. Medições de FPS também ficam por jogo.</Alert>
    </div>
  );
}
