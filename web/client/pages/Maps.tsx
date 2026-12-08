import { useState } from 'react';
import { Async, Card, PageHeader, Tabs } from '@/ui';
import { useAsync } from '@/hooks/useAsync';
import { api, type MapInfo } from '../api';

const AREA_ORDER = ['T', 'A', 'Mid', 'B', 'CT'];

function MapDetail({ m }: { m: MapInfo }) {
  const areas = [...new Set(m.callouts.map((c) => c.area))].sort((a, b) => (AREA_ORDER.indexOf(a) + 99) % 99 - (AREA_ORDER.indexOf(b) + 99) % 99 || a.localeCompare(b));
  return (
    <div className="grid g2">
      <Card title="Callouts" sub={`${m.callouts.length} nomes usados pela comunidade`}>
        {m.callouts.length === 0 ? <p className="muted small">Sem callouts cadastrados para este mapa.</p> : (
          <div className="stack">
            {areas.map((a) => (
              <div key={a}>
                <div className="tiny muted strong" style={{ textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 6 }}>{a === 'T' ? 'Base TR' : a === 'CT' ? 'Base CT' : a === 'Mid' ? 'Meio' : `Bomb ${a}`}</div>
                <div className="row">{m.callouts.filter((c) => c.area === a).map((c) => <span key={c.name} className="chip">{c.name}</span>)}</div>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title="Estratégias" sub="modelos para adaptar com o seu time">
        {m.strategies.length === 0 ? <p className="muted small">Ainda sem estratégias para este mapa. No app para Windows você pode criar e salvar as suas.</p> : (
          <div className="stack">
            {m.strategies.map((s) => (
              <div key={s.title} className="insight"><div><div className="k" style={{ color: 'var(--primary)' }}>{s.side === 'T' ? 'TR' : 'CT'} · {s.site}</div><div className="strong">{s.title}</div><div className="small muted">{s.description}</div></div></div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

export function MapsPage() {
  const { state, reload } = useAsync(() => api.maps(), []);
  const [sel, setSel] = useState('');
  return (
    <div className="page">
      <PageHeader eyebrow="Map pool" title="Mapas e callouts" desc="Mapas do Active Duty atual e os nomes de posições usados pela comunidade. Os mesmos dados do app, atualizados pelo repositório do projeto." />
      <Async state={state} reload={reload}>
        {(maps) => {
          const active = maps.filter((m) => m.activeDuty);
          const cur = maps.find((m) => m.id === sel) ?? active[0] ?? maps[0];
          if (!cur) return <p className="muted">Nenhum mapa cadastrado.</p>;
          return (
            <>
              <Tabs value={cur.id} onChange={setSel} tabs={maps.map((m) => ({ id: m.id, label: m.activeDuty ? m.name : <span className="muted">{m.name} (fora do pool)</span> }))} />
              <MapDetail m={cur} />
            </>
          );
        }}
      </Async>
    </div>
  );
}
