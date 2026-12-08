import { Fragment, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, Copy, Crosshair, Download, FlaskConical, GitCompare, Minus, Star, Upload, Users, Wand2 } from 'lucide-react';
import { open, save } from '@tauri-apps/plugin-dialog';
import { useApp } from '@/app/AppContext';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Alert, Async, Button, Card, Drawer, Empty, ExtLink, Field, Modal, PageHeader, ReliabilityBadge, SearchInput, SourceLine, Stat, Tabs, Toggle, useAction, useUi } from '@/ui';
import { ApplyCfgModal } from '@/cs2/ApplyCfgModal';
import { buildCfg } from '@/cs2/cfg';
import { fromShareCode, toConvars } from '@/cs2/crosshair';
import { cmPer360, convertSensitivity, edpi } from '@/utils/sensitivity';
import { flag, formatDateTime, initials, num } from '@/utils/format';
import type { CurrentConfig, ProDetail, ProRow } from '@/types/models';

const PAGE = 60;

function cfgFor(d: ProDetail): string {
  const s = d.settings;
  if (!s) return '';
  let crosshair: Record<string, string> | null = null;
  if (s.crosshairCode) { try { crosshair = toConvars(fromShareCode(s.crosshairCode)); } catch { crosshair = null; } }
  return buildCfg({ sensitivity: s.sensitivity, zoomSensitivity: s.zoomSensitivity, crosshair, viewmodel: s.viewmodel });
}

function PlayerDrawer({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const { state, reload } = useAsync(() => api.proDetail(id), [id]);
  const [apply, setApply] = useState<{ title: string; body: string } | null>(null);
  const [myDpi, setMyDpi] = useState(800);
  const { toast } = useUi();
  const nav = useNavigate();
  const copy = async (text: string, what: string) => { await navigator.clipboard.writeText(text); toast('success', `${what} copiado`); };
  const fav = async () => { await api.toggleFavorite('pro_player', id); reload(); onChanged(); };

  return (
    <Drawer
      title={state.status === 'ok' ? <span className="row nowrap">{state.data.player.nickname} <ReliabilityBadge value={state.data.player.effectiveReliability} /></span> : 'Jogador'}
      onClose={onClose}
      actions={state.status === 'ok' && <Button size="sm" variant="ghost" icon={<Star size={15} fill={state.data.player.favorite ? '#ff5722' : 'none'} color={state.data.player.favorite ? '#ff5722' : undefined} />} onClick={fav}>{state.data.player.favorite ? 'Favorito' : 'Favoritar'}</Button>}
    >
      <Async state={state} reload={reload}>
        {(d) => {
          const p = d.player; const s = d.settings;
          return (
            <>
              <div className="row nowrap" style={{ gap: 14 }}>
                <div className="avatar lg">{initials(p.nickname)}</div>
                <div className="stack tight" style={{ minWidth: 0 }}>
                  <div className="row"><h2 style={{ fontSize: 22 }}>{p.nickname}</h2>{p.countryCode && <span className="flag">{flag(p.countryCode)} {p.countryCode}</span>}</div>
                  <div className="muted">{p.realName ?? 'Nome não informado pela fonte'}</div>
                  <div className="row small">{p.teamName ? <span className="chip"><Users size={12} /> {p.teamName}{p.teamStanding ? ` · #${p.teamStanding} VRS` : ''}</span> : <span className="chip">Sem equipe no ranking</span>}</div>
                </div>
              </div>
              <SourceLine name={p.sourceName} url={p.sourceUrl} verifiedAt={p.verifiedAt} reliability={p.effectiveReliability} />
              {p.effectiveReliability === 'demo' && <div className="demo-ribbon"><FlaskConical size={14} /> Jogador fictício de demonstração. Não é a config de nenhum profissional real.</div>}

              {!s ? (
                <Card>
                  <Empty icon={<Wand2 size={20} />} title="Sem configuração publicada por uma fonte">
                    O ranking oficial da Valve traz elenco e equipe, mas não configs. Configs aparecem quando um feed comunitário com fonte citada é conectado na Central Data Sync, ou quando você importa um arquivo.
                  </Empty>
                </Card>
              ) : (
                <>
                  <Card title="Configuração" right={<ReliabilityBadge value={s.effectiveReliability} />}>
                    <div className="grid g3" style={{ marginBottom: 14 }}>
                      <Stat label="DPI" value={s.dpi} sm />
                      <Stat label="Sensibilidade" value={s.sensitivity} sm />
                      <Stat label="eDPI" value={num(s.edpi ?? edpi(s.dpi, s.sensitivity))} sm />
                    </div>
                    <dl className="kv">
                      <dt>Zoom</dt><dd>{s.zoomSensitivity ?? '—'}</dd>
                      <dt>cm/360°</dt><dd>{s.dpi && s.sensitivity ? `${num(cmPer360(s.dpi, s.sensitivity), 1)} cm` : '—'}</dd>
                      <dt>Polling rate</dt><dd>{s.pollingRateHz ? `${s.pollingRateHz} Hz` : '—'}</dd>
                      <dt>Resolução</dt><dd>{s.resolutionW ? `${s.resolutionW}×${s.resolutionH}` : '—'} {s.aspectRatio && <span className="muted">({s.aspectRatio}{s.scalingMode ? `, ${s.scalingMode}` : ''})</span>}</dd>
                      <dt>Taxa de atualização</dt><dd>{s.refreshRateHz ? `${s.refreshRateHz} Hz` : '—'}</dd>
                      <dt>Opções de inicialização</dt><dd className="mono">{s.launchOptions ?? '—'}</dd>
                    </dl>
                    <div className="divider" />
                    <SourceLine name={s.sourceName} url={s.sourceUrl} verifiedAt={s.verifiedAt} reliability={s.effectiveReliability} />
                  </Card>

                  {s.sensitivity && s.dpi && (
                    <Card title="Converter para o seu mouse" sub="Mesmo eDPI com o seu DPI">
                      <div className="row nowrap">
                        <Field label="Seu DPI"><input className="input" type="number" min={50} max={32000} value={myDpi} onChange={(e) => setMyDpi(Number(e.target.value))} /></Field>
                        <Stat label="Sua sensibilidade" value={myDpi > 0 ? convertSensitivity(s.sensitivity, s.dpi, myDpi) : null} sm />
                      </div>
                    </Card>
                  )}

                  {s.crosshairCode && (
                    <Card title="Mira" icon={<Crosshair size={16} />}>
                      <div className="row nowrap">
                        <code className="code-block" style={{ flex: 1, padding: '8px 10px' }}>{s.crosshairCode}</code>
                        <Button size="sm" icon={<Copy size={14} />} onClick={() => copy(s.crosshairCode!, 'Código da mira')}>Copiar</Button>
                        <Button size="sm" onClick={() => nav(`/crosshair?code=${encodeURIComponent(s.crosshairCode!)}`)}>Abrir no editor</Button>
                      </div>
                    </Card>
                  )}

                  <div className="row">
                    <Button variant="primary" icon={<Wand2 size={15} />} disabled={s.effectiveReliability === 'demo'} title={s.effectiveReliability === 'demo' ? 'Dados demonstrativos não podem ser aplicados ao jogo' : undefined}
                      onClick={() => setApply({ title: `config de ${p.nickname}`, body: cfgFor(d) })}>Aplicar ao CS2…</Button>
                    <Button icon={<Copy size={15} />} onClick={() => copy(cfgFor(d), 'Comandos')}>Copiar comandos</Button>
                  </div>
                </>
              )}

              {d.gear.length > 0 && (
                <Card title="Equipamento">
                  <dl className="kv">{d.gear.map((g) => <Fragment key={g.id}><dt style={{ textTransform: 'capitalize' }}>{g.gearType}</dt><dd>{g.productName} <ReliabilityBadge value={g.effectiveReliability} /></dd></Fragment>)}</dl>
                </Card>
              )}

              <Card title="Histórico de alterações" sub="Mudanças detectadas pelas sincronizações">
                {d.history.length === 0 ? <p className="muted small">Nenhuma mudança registrada ainda.</p> : (
                  <div className="stack tight">
                    {d.history.map((h) => (
                      <div key={h.id} className="row small">
                        <span className="chip">{h.field}</span>
                        <span className="mono">{h.oldValue ?? '—'}</span><span className="muted">→</span><span className="mono strong">{h.newValue ?? '—'}</span>
                        <span className="muted tiny" style={{ marginLeft: 'auto' }}>{h.sourceName} · {formatDateTime(h.changedAt)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
              {d.teammates.length > 0 && <div className="small muted">Companheiros de equipe: {d.teammates.map((t) => t.nickname).join(', ')}</div>}
              {apply && <ApplyCfgModal title={apply.title} body={apply.body} onClose={() => setApply(null)} />}
            </>
          );
        }}
      </Async>
    </Drawer>
  );
}

function CompareModal({ ids, onClose }: { ids: number[]; onClose: () => void }) {
  const { state } = useAsync(() => Promise.all(ids.map((i) => api.proDetail(i))), [ids.join(',')]);
  const [mine, setMine] = useState<CurrentConfig | null>(null);
  useEffect(() => { api.cs2ReadConfig().then(setMine).catch(() => setMine(null)); }, []);
  const rows: [string, (d: ProDetail) => number | string | null | undefined, number | string | null | undefined][] = [
    ['Equipe', (d) => d.player.teamName, '—'],
    ['DPI', (d) => d.settings?.dpi, null],
    ['Sensibilidade', (d) => d.settings?.sensitivity, mine?.sensitivity],
    ['eDPI', (d) => d.settings?.edpi ?? edpi(d.settings?.dpi, d.settings?.sensitivity), null],
    ['Zoom', (d) => d.settings?.zoomSensitivity, mine?.zoomSensitivity],
    ['Resolução', (d) => (d.settings?.resolutionW ? `${d.settings.resolutionW}×${d.settings.resolutionH}` : null), mine?.resolutionW ? `${mine.resolutionW}×${mine.resolutionH}` : null],
    ['Proporção', (d) => d.settings?.aspectRatio, mine?.aspectRatio],
    ['Hz', (d) => d.settings?.refreshRateHz, null],
    ['Polling', (d) => d.settings?.pollingRateHz, null],
    ['Confiabilidade', (d) => d.settings?.effectiveReliability ?? 'sem config', 'user'],
  ];
  return (
    <Modal title="Comparar configurações" onClose={onClose} wide>
      <Async state={state}>
        {(ds) => (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th />{ds.map((d) => <th key={d.player.id}>{d.player.nickname}</th>)}<th>Você (CS2)</th></tr></thead>
              <tbody>
                {rows.map(([label, get, me]) => (
                  <tr key={label}>
                    <td className="muted">{label}</td>
                    {ds.map((d) => { const v = get(d); return <td key={d.player.id} className="mono-num">{label === 'Confiabilidade' ? <ReliabilityBadge value={v as never} /> : v ?? '—'}</td>; })}
                    <td className="mono-num">{label === 'Confiabilidade' ? <ReliabilityBadge value="user" /> : me ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!mine && <p className="small muted" style={{ marginTop: 8 }}>Sua config não pôde ser lida (CS2 ou conta não encontrados).</p>}
          </div>
        )}
      </Async>
    </Modal>
  );
}

function RankingTab() {
  const { dataVersion } = useApp();
  const { state, reload } = useAsync(() => api.rankings(100), [dataVersion]);
  return (
    <Async state={state} reload={reload}>
      {(r) => r.items.length === 0 ? (
        <Card><Empty icon={<Users size={20} />} title="Ranking não sincronizado">Ative a fonte “Valve Regional Standings” na Central Data Sync e clique em Sincronizar.</Empty></Card>
      ) : (
        <Card flush title="Valve Regional Standings (global)" sub={`Publicado pela Valve · edição de ${r.asOf}`} right={r.items[0]?.sourceUrl && <ExtLink href={r.items[0].sourceUrl}>arquivo original</ExtLink>}>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="table">
              <thead><tr><th className="num">#</th><th /><th>Equipe</th><th>Elenco</th><th className="num">Pontos</th></tr></thead>
              <tbody>
                {r.items.map((t) => {
                  const d = t.previousStanding ? t.previousStanding - t.standing : 0;
                  return (
                    <tr key={t.teamId}>
                      <td className="num strong mono-num">{t.standing}</td>
                      <td style={{ width: 40 }}>{t.previousStanding == null ? <span className="tiny muted">novo</span> : d > 0 ? <span className="pos row nowrap tiny"><ArrowUpRight size={13} />{d}</span> : d < 0 ? <span className="neg row nowrap tiny"><ArrowDownRight size={13} />{-d}</span> : <Minus size={13} className="muted" />}</td>
                      <td className="strong">{t.name}</td>
                      <td className="muted small">{t.roster ?? '—'}</td>
                      <td className="num mono-num">{t.points}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </Async>
  );
}

export default function Pros() {
  const { dataVersion } = useApp();
  const [tab, setTab] = useState<'players' | 'ranking'>('players');
  const [q, setQ] = useState('');
  const [withSettings, setWithSettings] = useState(false);
  const [favs, setFavs] = useState(false);
  const [page, setPage] = useState(0);
  const [open_, setOpen] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [compare, setCompare] = useState(false);
  const [tick, setTick] = useState(0);
  const { busy, run } = useAction();
  const { confirm } = useUi();
  const [debounced, setDebounced] = useState('');
  useEffect(() => { const t = setTimeout(() => { setDebounced(q); setPage(0); }, 250); return () => clearTimeout(t); }, [q]);
  const filter = useMemo(() => ({ query: debounced || null, withSettings, favoritesOnly: favs, limit: PAGE, offset: page * PAGE }), [debounced, withSettings, favs, page]);
  const { state, reload } = useAsync(() => api.proList(filter), [filter, dataVersion, tick]);
  const toggleSel = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 4 ? s : [...s, id]));

  const doExport = async () => {
    const path = await save({ defaultPath: 'cs2-companion-configs.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (path) await run('export', () => api.proExport(selected, path), (n) => `${n} config(s) exportada(s)`);
  };
  const doImport = async () => {
    const path = await open({ multiple: false, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (typeof path !== 'string') return;
    const ok = await confirm({ title: 'Importar configs', body: <p className="muted">As configs do arquivo entram marcadas como <b>“Seu dado”</b> (não verificadas pelo app). Configs verificadas por uma fonte não são substituídas.</p>, confirmLabel: 'Importar' });
    if (!ok) return;
    const r = await run('import', () => api.proImport(path));
    if (r) { setTick((t) => t + 1); await confirm({ title: 'Importação concluída', body: <div className="stack tight"><p>{r.imported} jogador(es) importado(s).</p>{r.skipped.length > 0 && <><p className="muted small">Ignorados:</p><ul className="small muted">{r.skipped.map((s) => <li key={s}>{s}</li>)}</ul></>}</div>, confirmLabel: 'OK' }); }
  };
  const loadDemo = async () => { await run('demo', () => api.demoLoad(), 'Dados de demonstração carregados (marcados como DEMONSTRATIVO)'); setTick((t) => t + 1); };

  return (
    <div className="page">
      <PageHeader
        eyebrow="Profissionais"
        title="Configs de Pros"
        desc="Elencos do ranking oficial da Valve e configurações publicadas por fontes citadas. Cada dado mostra de onde veio e quando foi verificado."
        actions={<>
          <Button icon={<Upload size={15} />} loading={busy === 'import'} onClick={doImport}>Importar</Button>
          <Button icon={<Download size={15} />} disabled={!selected.length} loading={busy === 'export'} onClick={doExport}>Exportar ({selected.length})</Button>
          <Button variant="primary" icon={<GitCompare size={15} />} disabled={selected.length < 1} onClick={() => setCompare(true)}>Comparar ({selected.length})</Button>
        </>}
      />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'players', label: 'Jogadores' }, { id: 'ranking', label: 'Ranking oficial' }]} />
      {tab === 'ranking' ? <RankingTab /> : (
        <>
          <div className="row">
            <div style={{ flex: '1 1 280px', maxWidth: 420 }}><SearchInput value={q} onChange={setQ} placeholder="Buscar jogador, nome ou equipe…" /></div>
            <label className="check"><Toggle on={withSettings} onChange={(v) => { setWithSettings(v); setPage(0); }} label="Só com config" /> Só com config publicada</label>
            <label className="check"><Toggle on={favs} onChange={(v) => { setFavs(v); setPage(0); }} label="Só favoritos" /> Só favoritos</label>
          </div>
          <Async state={state} reload={reload}>
            {({ items, total }) => total === 0 && !debounced && !withSettings && !favs ? (
              <Card>
                <Empty icon={<Users size={22} />} title="Nenhum jogador ainda" action={<div className="row"><Button variant="primary" onClick={() => (window.location.hash = '#/datasync')}>Sincronizar ranking oficial</Button><Button icon={<FlaskConical size={15} />} loading={busy === 'demo'} onClick={loadDemo}>Ver com dados demonstrativos</Button></div>}>
                  Os jogadores vêm do ranking público da Valve (atualizado semanalmente). Dados demonstrativos são fictícios e ficam marcados em todas as telas.
                </Empty>
              </Card>
            ) : (
              <Card flush>
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th style={{ width: 36 }} /><th>Jogador</th><th>Equipe</th><th className="num">DPI</th><th className="num">Sens</th><th className="num">eDPI</th><th>Resolução</th><th>Origem</th><th style={{ width: 40 }} /></tr></thead>
                    <tbody>
                      {items.map((p: ProRow) => (
                        <tr key={p.id} className={`clickable ${selected.includes(p.id) ? 'selected' : ''}`} onClick={() => setOpen(p.id)}>
                          <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Selecionar ${p.nickname}`} checked={selected.includes(p.id)} onChange={() => toggleSel(p.id)} style={{ accentColor: 'var(--primary)' }} /></td>
                          <td><div className="row nowrap"><div className="avatar">{initials(p.nickname)}</div><div><div className="strong">{p.nickname} {p.countryCode && <span className="tiny">{flag(p.countryCode)}</span>}</div><div className="tiny muted">{p.realName ?? ''}</div></div></div></td>
                          <td>{p.teamName ? <span>{p.teamName} {p.teamStanding && <span className="muted tiny">#{p.teamStanding}</span>}</span> : <span className="muted">—</span>}</td>
                          <td className="num mono-num">{p.dpi ?? <span className="na">—</span>}</td>
                          <td className="num mono-num">{p.sensitivity ?? <span className="na">—</span>}</td>
                          <td className="num mono-num">{p.edpi != null ? num(p.edpi) : <span className="na">—</span>}</td>
                          <td className="small">{p.resolutionW ? `${p.resolutionW}×${p.resolutionH}` : <span className="na">—</span>}</td>
                          <td><div className="row nowrap"><ReliabilityBadge value={p.settingsReliability ?? p.effectiveReliability} /><span className="tiny muted">{p.settingsSourceName ?? p.sourceName ?? ''}</span></div></td>
                          <td>{p.favorite ? <Star size={15} fill="#ff5722" color="#ff5722" /> : null}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {items.length === 0 && <Empty title="Nenhum jogador com esses filtros" />}
                </div>
                <div className="row between" style={{ padding: '10px 14px', borderTop: '1px solid var(--border)' }}>
                  <span className="small muted">{total} jogador(es){selected.length ? ` · ${selected.length} selecionado(s) (máx. 4)` : ''}</span>
                  <div className="row">
                    <Button size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Anterior</Button>
                    <span className="small muted">página {page + 1} de {Math.max(1, Math.ceil(total / PAGE))}</span>
                    <Button size="sm" disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)}>Próxima</Button>
                  </div>
                </div>
              </Card>
            )}
          </Async>
          <Alert tone="info">Configurações de pros só aparecem quando publicadas por uma fonte que o app pode usar (feed comunitário com fonte citada ou importação sua). A data da última verificação de cada dado aparece no detalhe do jogador.</Alert>
        </>
      )}
      {open_ !== null && <PlayerDrawer id={open_} onClose={() => setOpen(null)} onChanged={() => setTick((t) => t + 1)} />}
      {compare && <CompareModal ids={selected} onClose={() => setCompare(false)} />}
    </div>
  );
}
