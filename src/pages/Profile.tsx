import { useEffect, useState } from 'react';
import { Award, Lock, Plus, Target, Trash2, User } from 'lucide-react';
import { useApp } from '@/app/AppContext';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Async, Button, Card, Empty, Field, Modal, PageHeader, useAction, useUi } from '@/ui';
import { formatDateTime, formatDay, num, timeAgo } from '@/utils/format';
import type { SteamAccount } from '@/types/models';

const METRICS: Record<string, { label: string; unit: string; hint: string }> = {
  kd: { label: 'K/D', unit: '', hint: 'ex.: 1.2' }, adr: { label: 'ADR', unit: '', hint: 'ex.: 85' }, hs_pct: { label: 'HS%', unit: '%', hint: 'ex.: 50' },
  win_rate: { label: 'Taxa de vitória', unit: '%', hint: 'ex.: 55' }, matches_played: { label: 'Partidas jogadas', unit: '', hint: 'ex.: 30' }, custom: { label: 'Personalizada (manual)', unit: '', hint: 'qualquer número' },
};
const ACTIVITY: Record<string, string> = {
  cs2_cfg_applied: 'Aplicou uma config ao CS2', cs2_autoexec: 'Adicionou o cs2companion ao autoexec', gsi_installed: 'Instalou a integração GSI',
  crosshair_created: 'Criou uma mira', tweak_applied: 'Aplicou um ajuste do Windows', change_reverted: 'Desfez uma alteração', profile_applied: 'Aplicou um perfil de desempenho',
  profile_reverted: 'Reverteu um perfil', pro_export: 'Exportou configs', pro_import: 'Importou configs', match_added: 'Registrou uma partida', strategy_created: 'Criou uma estratégia',
  goal_created: 'Criou uma meta', sync_manual: 'Sincronizou uma fonte', secret_set: 'Configurou uma chave de API', backup_created: 'Criou um backup', onboarding_completed: 'Concluiu a configuração inicial',
};

function ProfileCard() {
  const { profile, reloadProfile } = useApp();
  const [f, setF] = useState({ nickname: '', steamId64: '', faceitNickname: '' });
  const [accounts, setAccounts] = useState<SteamAccount[]>([]);
  const { busy, run } = useAction();
  useEffect(() => { if (profile) setF({ nickname: profile.nickname ?? '', steamId64: profile.steamId64 ?? '', faceitNickname: profile.faceitNickname ?? '' }); }, [profile]);
  useEffect(() => { api.cs2Status().then((s) => setAccounts(s.accounts)).catch(() => {}); }, []);
  return (
    <Card title="Seu perfil" icon={<User size={16} />}>
      <div className="stack">
        <Field label="Apelido"><input className="input" value={f.nickname} maxLength={40} onChange={(e) => setF({ ...f, nickname: e.target.value })} /></Field>
        <Field label="SteamID64" hint="Usada para nome/avatar via Steam Web API (opcional).">
          <div className="row nowrap">
            <input className="input mono" value={f.steamId64} placeholder="7656119…" onChange={(e) => setF({ ...f, steamId64: e.target.value.trim() })} />
            {accounts.length > 0 && (
              <select className="select" style={{ width: 200 }} aria-label="Contas desta Steam" value="" onChange={(e) => { const a = accounts.find((x) => x.steamId64 === e.target.value); if (a) setF({ ...f, steamId64: a.steamId64, nickname: f.nickname || a.personaName }); }}>
                <option value="">Detectar desta Steam…</option>
                {accounts.map((a) => <option key={a.steamId64} value={a.steamId64}>{a.personaName || a.accountName}</option>)}
              </select>
            )}
          </div>
        </Field>
        <Field label="Nickname FACEIT" hint="Para importar suas partidas (requer chave da FACEIT em Data Sync)."><input className="input" value={f.faceitNickname} onChange={(e) => setF({ ...f, faceitNickname: e.target.value.trim() })} /></Field>
        <div className="row"><Button variant="primary" loading={busy === 'save'} onClick={() => run('save', () => api.profileUpdate({ nickname: f.nickname || null, steamId64: f.steamId64 || null, faceitNickname: f.faceitNickname }), 'Perfil salvo').then(reloadProfile)}>Salvar perfil</Button></div>
      </div>
    </Card>
  );
}

function GoalModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [g, setG] = useState({ metric: 'kd', title: '', target: '', startsOn: today, endsOn: '' });
  const { busy, run } = useAction();
  const m = METRICS[g.metric]!;
  const submit = () => run('save', () => api.goalCreate({ metric: g.metric, title: g.title || `${m.label} ${g.target}${m.unit}`, target: Number(g.target), startsOn: g.startsOn, endsOn: g.endsOn || null }), 'Meta criada').then((id) => { if (id) { onSaved(); onClose(); } });
  return (
    <Modal title="Nova meta" onClose={onClose} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" disabled={!(Number(g.target) > 0)} loading={busy === 'save'} onClick={submit}>Criar meta</Button></>}>
      <div className="grid g2">
        <Field label="Métrica"><select className="select" value={g.metric} onChange={(e) => setG({ ...g, metric: e.target.value })}>{Object.entries(METRICS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
        <Field label="Alvo" hint={m.hint}><input className="input" type="number" step="0.01" value={g.target} onChange={(e) => setG({ ...g, target: e.target.value })} /></Field>
        <Field label="A partir de"><input className="input" type="date" value={g.startsOn} onChange={(e) => setG({ ...g, startsOn: e.target.value })} /></Field>
        <Field label="Até (opcional)"><input className="input" type="date" value={g.endsOn} onChange={(e) => setG({ ...g, endsOn: e.target.value })} /></Field>
      </div>
      <Field label="Título (opcional)"><input className="input" value={g.title} maxLength={80} placeholder={`${m.label} ${g.target || '…'}${m.unit}`} onChange={(e) => setG({ ...g, title: e.target.value })} /></Field>
      <p className="small muted">O progresso é medido só com partidas registradas dentro do período (dados demonstrativos não contam).</p>
    </Modal>
  );
}

export default function Profile() {
  const { dataVersion } = useApp();
  const [tick, setTick] = useState(0);
  const goals = useAsync(() => api.goals(), [dataVersion, tick]);
  const ach = useAsync(() => api.achievements(), [dataVersion, tick]);
  const act = useAsync(() => api.activity(40), [tick]);
  const [adding, setAdding] = useState(false);
  const { confirm } = useUi();
  const { run } = useAction();
  return (
    <div className="page">
      <PageHeader eyebrow="Você" title="Perfil e progresso" desc="Metas medidas pelas suas partidas, conquistas internas do app e o histórico do que você fez." />
      <div className="grid" style={{ gridTemplateColumns: 'minmax(300px, 1fr) minmax(0, 2fr)' }}>
        <ProfileCard />
        <Card title="Metas" icon={<Target size={16} />} right={<Button size="sm" variant="primary" icon={<Plus size={14} />} onClick={() => setAdding(true)}>Nova meta</Button>}>
          <Async state={goals.state} reload={goals.reload}>
            {(list) => list.length === 0 ? <Empty title="Nenhuma meta">Ex.: “K/D 1,2 este mês” ou “30 partidas até o fim do mês”.</Empty> : (
              <div className="stack">
                {list.map((g) => {
                  const m = METRICS[g.metric];
                  return (
                    <div key={g.id} className="meter" style={{ paddingBottom: 10, borderBottom: '1px solid #1c1f2c' }}>
                      <div className="row between">
                        <div><span className="strong">{g.title}</span> <span className={`chip ${g.status === 'achieved' ? 'pos' : ''}`}>{g.status === 'active' ? 'ativa' : g.status === 'achieved' ? 'concluída' : g.status === 'failed' ? 'não atingida' : 'arquivada'}</span></div>
                        <div className="row">
                          <span className="mono-num small">{g.metric === 'custom' ? '—' : `${num(g.current, g.metric === 'kd' ? 2 : 1)}${m?.unit ?? ''}`} / {num(g.target, g.metric === 'kd' ? 2 : 1)}{m?.unit}</span>
                          {g.status !== 'archived' && <Button size="sm" variant="ghost" onClick={async () => { await run('arc', () => api.goalSetStatus(g.id, 'archived')); setTick((t) => t + 1); }}>Arquivar</Button>}
                          <Button size="sm" iconOnly variant="ghost" aria-label="Excluir meta" icon={<Trash2 size={13} />} onClick={async () => { if (await confirm({ title: 'Excluir meta', body: <p>Excluir “{g.title}”?</p>, danger: true, confirmLabel: 'Excluir' })) { await run('del', () => api.goalDelete(g.id)); setTick((t) => t + 1); } }} />
                        </div>
                      </div>
                      <div className={`progress ${g.status === 'achieved' ? 'pos' : ''}`}><div style={{ width: `${g.progressPct ?? 0}%` }} /></div>
                      <div className="tiny muted">{formatDay(g.startsOn)}{g.endsOn ? ` até ${formatDay(g.endsOn)}` : ' em diante'}{g.current == null && g.metric !== 'custom' ? ' · sem partidas no período ainda' : ''}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </Async>
        </Card>
      </div>
      <Card title="Conquistas" icon={<Award size={16} />} sub="Internas do app, liberadas pelo seu uso real">
        <Async state={ach.state} reload={ach.reload}>
          {(list) => (
            <div className="grid g4">
              {list.map((a) => (
                <div key={a.key} className="card" style={{ background: a.unlockedAt ? 'radial-gradient(120% 120% at 100% 0%, rgb(255 87 34 / 0.16), transparent 60%), var(--surface-2)' : 'var(--bg)', opacity: a.unlockedAt ? 1 : 0.65 }}>
                  <div className="row nowrap" style={{ marginBottom: 6 }}>{a.unlockedAt ? <Award size={18} color="#ff5722" /> : <Lock size={16} color="#5d6073" />}<span className="strong">{a.title}</span></div>
                  <div className="small muted">{a.description}</div>
                  {a.unlockedAt && <div className="tiny" style={{ marginTop: 6, color: 'var(--primary)' }}>desbloqueada {timeAgo(a.unlockedAt)}</div>}
                </div>
              ))}
            </div>
          )}
        </Async>
      </Card>
      <Card title="Atividade recente">
        <Async state={act.state} reload={act.reload}>
          {(rows) => rows.length === 0 ? <p className="muted small">Nada ainda.</p> : (
            <div className="list">{rows.map((r) => <div key={r.id} className="list-item"><span className="dot on" /><span style={{ flex: 1 }}>{ACTIVITY[r.type] ?? r.type}</span><span className="tiny muted">{formatDateTime(r.createdAt)}</span></div>)}</div>
          )}
        </Async>
      </Card>
      {adding && <GoalModal onClose={() => setAdding(false)} onSaved={() => setTick((t) => t + 1)} />}
    </div>
  );
}
