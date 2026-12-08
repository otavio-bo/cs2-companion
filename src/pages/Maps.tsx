import { useEffect, useState } from 'react';
import { ArrowLeft, Copy, Download, ImagePlus, MapPin, Plus, Star, Trash2, Upload } from 'lucide-react';
import { open, save } from '@tauri-apps/plugin-dialog';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Alert, Async, Button, Card, Empty, Field, Modal, PageHeader, Segmented, Tabs, useAction, useUi } from '@/ui';
import type { Callout, Lineup, MapDetail, MapRow, Strategy } from '@/types/models';
import { useApp } from '@/app/AppContext';

const UTIL_LABEL = { smoke: 'Smoke', flash: 'Flash', molotov: 'Molotov', he: 'HE' } as const;
const UTIL_COLOR = { smoke: '#b0b7c9', flash: '#ffe066', molotov: '#ff7a3d', he: '#ff5252' } as const;

function Radar({ mapId, version, children, onPick }: { mapId: string; version: number; children?: React.ReactNode; onPick?: (x: number, y: number) => void }) {
  const [img, setImg] = useState<string | null>(null);
  useEffect(() => { api.mapRadar(mapId).then(setImg).catch(() => setImg(null)); }, [mapId, version]);
  return (
    <div className="radar" onClick={(e) => {
      if (!onPick) return;
      const r = e.currentTarget.getBoundingClientRect();
      onPick(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
    }}>
      {img && <img src={img} alt="Radar do mapa" />}
      {!img && <div className="muted small" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center', padding: 24, pointerEvents: 'none' }}>Sem imagem de radar. Use “Definir imagem do radar” com uma imagem sua (ex.: captura do overview do jogo).</div>}
      {children}
    </div>
  );
}

function CalloutsTab({ d, reload, radarV, setRadarV }: { d: MapDetail; reload: () => void; radarV: number; setRadarV: (f: (v: number) => number) => void }) {
  const [sel, setSel] = useState<Callout | null>(null);
  const [newName, setNewName] = useState('');
  const { busy, run } = useAction();
  const pick = async (x: number, y: number) => {
    if (!sel) return;
    await run('pin', () => api.calloutSave({ ...sel, x, y }));
    setSel(null); reload();
  };
  const setRadar = async () => {
    const path = await open({ multiple: false, filters: [{ name: 'Imagem', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    if (typeof path === 'string') { await run('radar', () => api.mapSetRadar(d.map.id, path), 'Imagem do radar definida'); setRadarV((v) => v + 1); }
  };
  return (
    <div className="grid g2">
      <Card title="Radar" sub={sel ? `Clique no radar para posicionar “${sel.name}”` : 'Selecione um callout ao lado e clique no radar para posicioná-lo'} right={<Button size="sm" icon={<ImagePlus size={14} />} loading={busy === 'radar'} onClick={setRadar}>Definir imagem do radar</Button>}>
        <Radar mapId={d.map.id} version={radarV} onPick={sel ? pick : undefined}>
          {d.callouts.filter((c) => c.x != null && c.y != null).map((c) => (
            <span key={c.id} className={`radar-pin ${sel?.id === c.id ? 'sel' : ''}`} style={{ left: `${c.x! * 100}%`, top: `${c.y! * 100}%` }} onClick={(e) => { e.stopPropagation(); setSel(c); }}>{c.name}</span>
          ))}
        </Radar>
        <p className="tiny muted" style={{ marginTop: 8 }}>O app não inclui imagens de radar da Valve (direitos autorais). As posições ficam salvas no seu computador.</p>
      </Card>
      <Card title={`Callouts (${d.callouts.length})`} sub={`${d.callouts.filter((c) => c.x != null).length} posicionados no radar`}>
        <div className="row nowrap" style={{ marginBottom: 10 }}>
          <input className="input" placeholder="Novo callout (ex.: Janela)" value={newName} maxLength={40} onChange={(e) => setNewName(e.target.value)} />
          <Button icon={<Plus size={14} />} disabled={!newName.trim()} onClick={async () => { await run('add', () => api.calloutSave({ mapId: d.map.id, name: newName.trim() }), 'Callout adicionado'); setNewName(''); reload(); }}>Adicionar</Button>
        </div>
        <div className="list" style={{ maxHeight: 520, overflowY: 'auto' }}>
          {d.callouts.map((c) => (
            <div key={c.id} className="list-item" style={{ background: sel?.id === c.id ? 'rgb(255 87 34 / 0.08)' : undefined }}>
              <MapPin size={14} color={c.x != null ? '#00e676' : '#5d6073'} />
              <span className="strong" style={{ flex: 1 }}>{c.name}</span>
              {c.area && <span className="chip">{c.area}</span>}
              <Button size="sm" variant={sel?.id === c.id ? 'primary' : 'default'} onClick={() => setSel(sel?.id === c.id ? null : c)}>{c.x != null ? 'Mover' : 'Posicionar'}</Button>
              <Button size="sm" iconOnly variant="ghost" aria-label="Excluir" icon={<Trash2 size={13} />} onClick={async () => { await run('del', () => api.calloutDelete(c.id)); reload(); }} />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function StrategyModal({ mapId, initial, onClose, onSaved }: { mapId: string; initial: Partial<Strategy> | null; onClose: () => void; onSaved: () => void }) {
  const [s, setS] = useState({ side: initial?.side ?? 'T', site: initial?.site ?? 'A', title: initial?.title ?? '', description: initial?.description ?? '', steps: (initial?.steps ?? ['']).join('\n'), author: initial?.author ?? '' });
  const { busy, run } = useAction();
  const editing = initial?.id != null && initial.origin !== 'builtin';
  const submit = () => run('save', () => api.strategySave({
    id: editing ? initial!.id : null, mapId, side: s.side, site: s.site || null, title: s.title, description: s.description || null,
    steps: s.steps.split('\n').map((l) => l.trim()).filter(Boolean), lineupIds: initial?.lineupIds ?? [], author: s.author || null,
  }), 'Estratégia salva').then((id) => { if (id) { onSaved(); onClose(); } });
  return (
    <Modal title={editing ? 'Editar estratégia' : 'Nova estratégia'} onClose={onClose} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy === 'save'} disabled={!s.title.trim()} onClick={submit}>Salvar</Button></>}>
      <div className="grid g3">
        <Field label="Lado"><select className="select" value={s.side} onChange={(e) => setS({ ...s, side: e.target.value as 'T' | 'CT' })}><option value="T">TR</option><option value="CT">CT</option></select></Field>
        <Field label="Bomb site"><select className="select" value={s.site ?? ''} onChange={(e) => setS({ ...s, site: e.target.value })}><option value="A">A</option><option value="B">B</option><option value="Mid">Meio</option><option value="">Geral</option></select></Field>
        <Field label="Autor"><input className="input" value={s.author} onChange={(e) => setS({ ...s, author: e.target.value })} /></Field>
      </div>
      <Field label="Título"><input className="input" value={s.title} maxLength={80} onChange={(e) => setS({ ...s, title: e.target.value })} /></Field>
      <Field label="Descrição"><textarea className="textarea" style={{ fontFamily: 'var(--font)' }} value={s.description} onChange={(e) => setS({ ...s, description: e.target.value })} /></Field>
      <Field label="Passos (um por linha)"><textarea className="textarea" style={{ minHeight: 160, fontFamily: 'var(--font)' }} value={s.steps} onChange={(e) => setS({ ...s, steps: e.target.value })} /></Field>
    </Modal>
  );
}

function StrategiesTab({ d, reload }: { d: MapDetail; reload: () => void }) {
  const [side, setSide] = useState<'all' | 'T' | 'CT'>('all');
  const [edit, setEdit] = useState<Partial<Strategy> | null | undefined>(undefined);
  const [sel, setSel] = useState<number[]>([]);
  const { busy, run } = useAction();
  const { confirm } = useUi();
  const list = d.strategies.filter((s) => side === 'all' || s.side === side);
  const exp = async () => {
    const path = await save({ defaultPath: `estrategias-${d.map.id}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (path) await run('exp', () => api.strategiesExport(sel, path), (n) => `${n} estratégia(s) exportada(s) para compartilhar`);
  };
  const imp = async () => {
    const path = await open({ multiple: false, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (typeof path === 'string') { await run('imp', () => api.strategiesImport(path), (n) => `${n} estratégia(s) importada(s)`); reload(); }
  };
  return (
    <div className="stack">
      <div className="row">
        <Segmented value={side} onChange={setSide} options={[{ id: 'all', label: 'Todas' }, { id: 'T', label: 'TR' }, { id: 'CT', label: 'CT' }]} />
        <div className="topbar-spacer" />
        <Button icon={<Upload size={14} />} loading={busy === 'imp'} onClick={imp}>Importar</Button>
        <Button icon={<Download size={14} />} disabled={!sel.length} loading={busy === 'exp'} onClick={exp}>Compartilhar ({sel.length})</Button>
        <Button variant="primary" icon={<Plus size={14} />} onClick={() => setEdit(null)}>Nova estratégia</Button>
      </div>
      {list.length === 0 ? <Card><Empty title="Nenhuma estratégia" /></Card> : (
        <div className="grid g2">
          {list.map((s) => (
            <Card key={s.id} title={<span className="row nowrap"><input type="checkbox" aria-label="Selecionar" checked={sel.includes(s.id)} onChange={() => setSel((x) => x.includes(s.id) ? x.filter((i) => i !== s.id) : [...x, s.id])} style={{ accentColor: 'var(--primary)' }} />{s.title}</span>}
              sub={`${s.side === 'T' ? 'TR' : 'CT'}${s.site ? ` · ${s.site}` : ''} · ${s.origin === 'builtin' ? 'modelo do app' : s.origin === 'imported' ? 'importada' : `sua${s.author ? ` (${s.author})` : ''}`}`}
              right={<>
                <Button size="sm" iconOnly variant="ghost" aria-label="Favoritar" icon={<Star size={14} fill={s.favorite ? '#ff5722' : 'none'} color={s.favorite ? '#ff5722' : undefined} />} onClick={async () => { await api.toggleFavorite('strategy', s.id); reload(); }} />
                {s.origin === 'builtin'
                  ? <Button size="sm" icon={<Copy size={13} />} onClick={() => setEdit({ ...s, id: undefined, title: `${s.title} (minha versão)` })}>Duplicar</Button>
                  : <>
                    <Button size="sm" onClick={() => setEdit(s)}>Editar</Button>
                    <Button size="sm" iconOnly variant="ghost" aria-label="Excluir" icon={<Trash2 size={13} />} onClick={async () => { if (await confirm({ title: 'Excluir estratégia', body: <p>Excluir “{s.title}”?</p>, danger: true, confirmLabel: 'Excluir' })) { await run('del', () => api.strategyDelete(s.id)); reload(); } }} />
                  </>}
              </>}>
              {s.description && <p className="muted small" style={{ marginBottom: 8 }}>{s.description}</p>}
              <ol className="small" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>{s.steps.map((st, i) => <li key={i}>{st}</li>)}</ol>
            </Card>
          ))}
        </div>
      )}
      {edit !== undefined && <StrategyModal mapId={d.map.id} initial={edit} onClose={() => setEdit(undefined)} onSaved={reload} />}
    </div>
  );
}

function LineupsTab({ d, reload, radarV }: { d: MapDetail; reload: () => void; radarV: number }) {
  const blank = { utilityType: 'smoke' as Lineup['utilityType'], side: 'T' as 'T' | 'CT', site: 'A', title: '', throwType: 'Pulo + clique esquerdo', instructions: '', fromX: null as number | null, fromY: null as number | null, toX: null as number | null, toY: null as number | null };
  const [f, setF] = useState<typeof blank & { id?: number }>(blank);
  const [stage, setStage] = useState<'from' | 'to' | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const { busy, run } = useAction();
  const pick = (x: number, y: number) => {
    if (stage === 'from') { setF({ ...f, fromX: x, fromY: y }); setStage('to'); }
    else if (stage === 'to') { setF({ ...f, toX: x, toY: y }); setStage(null); }
  };
  const submit = () => run('save', () => api.lineupSave({ ...f, mapId: d.map.id, site: f.site || null, id: f.id ?? null }), 'Lineup salvo').then((id) => { if (id) { setF(blank); reload(); } });
  const shown = d.lineups.filter((l) => focus == null || l.id === focus);
  const lines = [...shown.map((l) => ({ ...l, draft: false })), ...(f.fromX != null ? [{ ...f, id: -1, draft: true }] : [])];
  return (
    <div className="grid g2">
      <Card title="Radar" sub={stage === 'from' ? 'Clique onde o jogador fica (origem)' : stage === 'to' ? 'Clique onde o utilitário cai (destino)' : 'Lineups desenhados no radar'}>
        <Radar mapId={d.map.id} version={radarV} onPick={stage ? pick : undefined}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            {lines.filter((l) => l.fromX != null && l.toX != null).map((l) => (
              <g key={l.id}>
                <line x1={l.fromX! * 100} y1={l.fromY! * 100} x2={l.toX! * 100} y2={l.toY! * 100} stroke={UTIL_COLOR[l.utilityType]} strokeWidth={0.5} strokeDasharray={l.draft ? '1.5 1' : undefined} />
                <circle cx={l.toX! * 100} cy={l.toY! * 100} r={1.6} fill={UTIL_COLOR[l.utilityType]} opacity={0.8} />
                <circle cx={l.fromX! * 100} cy={l.fromY! * 100} r={0.9} fill="#fff" />
              </g>
            ))}
            {f.fromX != null && f.toX == null && <circle cx={f.fromX * 100} cy={f.fromY! * 100} r={1} fill="#fff" />}
          </svg>
        </Radar>
      </Card>
      <div className="stack">
        <Card title={f.id ? 'Editar lineup' : 'Novo lineup'}>
          <div className="stack">
            <div className="grid g3">
              <Field label="Tipo"><select className="select" value={f.utilityType} onChange={(e) => setF({ ...f, utilityType: e.target.value as Lineup['utilityType'] })}>{Object.entries(UTIL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Lado"><select className="select" value={f.side} onChange={(e) => setF({ ...f, side: e.target.value as 'T' | 'CT' })}><option value="T">TR</option><option value="CT">CT</option></select></Field>
              <Field label="Site"><select className="select" value={f.site} onChange={(e) => setF({ ...f, site: e.target.value })}><option value="A">A</option><option value="B">B</option><option value="Mid">Meio</option><option value="">—</option></select></Field>
            </div>
            <Field label="Título"><input className="input" value={f.title} maxLength={80} placeholder="Ex.: Smoke da janela pelo spawn TR" onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <Field label="Como jogar"><input className="input" value={f.throwType} onChange={(e) => setF({ ...f, throwType: e.target.value })} /></Field>
            <Field label="Instruções / mira"><textarea className="textarea" style={{ fontFamily: 'var(--font)', minHeight: 70 }} value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} /></Field>
            <div className="row">
              <Button size="sm" icon={<MapPin size={13} />} variant={stage ? 'primary' : 'default'} onClick={() => setStage(stage ? null : 'from')}>{stage ? 'Cancelar marcação' : f.fromX != null ? 'Remarcar no radar' : 'Marcar no radar'}</Button>
              <span className="small muted">{f.toX != null ? 'origem e destino marcados' : f.fromX != null ? 'origem marcada' : 'opcional'}</span>
              <div className="topbar-spacer" />
              {f.id && <Button size="sm" onClick={() => setF(blank)}>Novo</Button>}
              <Button size="sm" variant="primary" loading={busy === 'save'} disabled={!f.title.trim()} onClick={submit}>Salvar lineup</Button>
            </div>
          </div>
        </Card>
        <Card title={`Lineups (${d.lineups.length})`}>
          {d.lineups.length === 0 ? <p className="muted small">Nenhum lineup salvo para este mapa.</p> : (
            <div className="list">
              {d.lineups.map((l) => (
                <div key={l.id} className="list-item" onMouseEnter={() => setFocus(l.id)} onMouseLeave={() => setFocus(null)}>
                  <span className="dot" style={{ background: UTIL_COLOR[l.utilityType] }} />
                  <div style={{ flex: 1, minWidth: 0 }}><div className="strong ellipsis">{l.title}</div><div className="tiny muted">{UTIL_LABEL[l.utilityType]} · {l.side === 'T' ? 'TR' : 'CT'}{l.site ? ` · ${l.site}` : ''}{l.throwType ? ` · ${l.throwType}` : ''}</div></div>
                  <Button size="sm" onClick={() => setF({ ...blank, ...l, site: l.site ?? '', throwType: l.throwType ?? '', instructions: l.instructions ?? '' })}>Editar</Button>
                  <Button size="sm" iconOnly variant="ghost" aria-label="Excluir" icon={<Trash2 size={13} />} onClick={async () => { await run('del', () => api.lineupDelete(l.id)); reload(); }} />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function MapView({ id, onBack }: { id: string; onBack: () => void }) {
  const { state, reload } = useAsync(() => api.mapDetail(id), [id]);
  const [tab, setTab] = useState<'strategies' | 'lineups' | 'callouts'>('strategies');
  const [radarV, setRadarV] = useState(0);
  return (
    <div className="page">
      <Async state={state} reload={reload}>
        {(d) => (
          <>
            <PageHeader eyebrow="Mapas e táticas" title={d.map.displayName} desc={`${d.strategies.length} estratégias · ${d.lineups.length} lineups · ${d.callouts.length} callouts`}
              actions={<Button icon={<ArrowLeft size={15} />} onClick={onBack}>Todos os mapas</Button>} />
            <Tabs value={tab} onChange={setTab} tabs={[{ id: 'strategies', label: 'Estratégias' }, { id: 'lineups', label: 'Utilitários' }, { id: 'callouts', label: 'Callouts e radar' }]} />
            {tab === 'strategies' && <StrategiesTab d={d} reload={reload} />}
            {tab === 'lineups' && <LineupsTab d={d} reload={reload} radarV={radarV} />}
            {tab === 'callouts' && <CalloutsTab d={d} reload={reload} radarV={radarV} setRadarV={setRadarV} />}
          </>
        )}
      </Async>
    </div>
  );
}

function MapCard({ m, onOpen }: { m: MapRow; onOpen: () => void }) {
  return (
    <button className="card accent" style={{ textAlign: 'left', cursor: 'pointer', opacity: m.activeDuty ? 1 : 0.75 }} onClick={onOpen}>
      <div className="row between"><h3 style={{ fontSize: 20 }}>{m.displayName}</h3>{m.activeDuty ? <span className="chip">Active Duty</span> : <span className="chip">Fora do pool</span>}</div>
      <div className="tiny muted mono" style={{ margin: '2px 0 14px' }}>{m.id}</div>
      <div className="grid g3">
        <div className="stat"><span className="stat-label">Táticas</span><span className="stat-value sm">{m.strategies}</span></div>
        <div className="stat"><span className="stat-label">Lineups</span><span className="stat-value sm">{m.lineups}</span></div>
        <div className="stat"><span className="stat-label">Callouts</span><span className="stat-value sm">{m.callouts}</span></div>
      </div>
    </button>
  );
}

export default function Maps() {
  const [sel, setSel] = useState<string | null>(null);
  const { dataVersion } = useApp();
  const { state, reload } = useAsync(() => api.maps(), [sel, dataVersion]);
  if (sel) return <MapView id={sel} onBack={() => setSel(null)} />;
  return (
    <div className="page">
      <PageHeader eyebrow="Mapas e táticas" title="Mapas e estratégias" desc="Callouts, lineups de utilitários e estratégias por mapa. Crie, edite e compartilhe as suas; os modelos do app servem de ponto de partida." />
      <Async state={state} reload={reload}>
        {(maps) => {
          const active = maps.filter((m) => m.activeDuty);
          const others = maps.filter((m) => !m.activeDuty);
          return (
            <>
              <div className="grid g-auto">{active.map((m) => <MapCard key={m.id} m={m} onOpen={() => setSel(m.id)} />)}</div>
              {others.length > 0 && (
                <>
                  <h3 style={{ fontSize: 16, marginTop: 12 }}>Fora do map pool atual</h3>
                  <p className="muted small" style={{ marginTop: -6 }}>Suas estratégias e callouts continuam guardados.</p>
                  <div className="grid g-auto">{others.map((m) => <MapCard key={m.id} m={m} onOpen={() => setSel(m.id)} />)}</div>
                </>
              )}
            </>
          );
        }}
      </Async>
      <Alert tone="info">O map pool é atualizado sozinho pela fonte "Conteúdo do app" no Data Sync. Modelos de estratégia do app são pontos de partida genéricos: duplique para adaptar ao seu time.</Alert>
    </div>
  );
}
