import { useState } from 'react';
import { Database, KeyRound, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { useApp } from '@/app/AppContext';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Badge } from '@/components/Badge';
import { Alert, Async, Button, Card, ExtLink, Field, Modal, PageHeader, Stat, Tabs, Toggle, useAction, useUi } from '@/ui';
import { availabilityLabel, availabilityTone, statusLabel } from '@/integrations/sourceLabels';
import { formatDateTime, minutesLabel, timeAgo } from '@/utils/format';
import type { SourceView } from '@/types/models';

const KEY_INFO: Record<string, { label: string; help: string; url: string }> = {
  steam_api_key: { label: 'Steam Web API', help: 'Para nome e avatar do seu perfil Steam.', url: 'https://steamcommunity.com/dev/apikey' },
  faceit_api_key: { label: 'FACEIT Data API', help: 'Para importar suas partidas da FACEIT (chave de servidor “Server-side”).', url: 'https://developers.faceit.com' },
  github_token: { label: 'GitHub (opcional)', help: 'Aumenta o limite de consultas ao GitHub. Use um token sem permissões.', url: 'https://github.com/settings/tokens' },
};
const INTERVALS = [60, 360, 720, 1440, 4320, 10080];
const STATUS_TONE = { ok: 'positive', error: 'danger', syncing: 'warning', needs_config: 'warning', idle: 'neutral', disabled: 'neutral' } as const;

function SourceCard({ s, onChange }: { s: SourceView; onChange: () => void }) {
  const { busy, run } = useAction();
  const { settings, setSetting } = useApp();
  const [repo, setRepo] = useState(String(settings['datasync.community_feed_repo'] ?? ''));
  const blocked = s.availability === 'requires_authorization' || s.availability === 'not_available';
  const sync = () => run('sync', () => api.syncNow(s.id), (r) => `${s.name}: ${r.itemsCreated} novo(s), ${r.itemsUpdated} atualizado(s), ${r.itemsUnchanged} sem mudança`).then(onChange);
  return (
    <Card title={s.name} sub={s.kind === 'local' ? 'Local (no seu computador)' : s.baseUrl ?? ''}
      right={<><Badge tone={availabilityTone(s.availability)}>{availabilityLabel[s.availability]}</Badge>{!blocked && <Badge tone={STATUS_TONE[s.status]}>{statusLabel[s.status]}</Badge>}</>}>
      <p className="small muted" style={{ marginBottom: 12 }}>{s.availabilityNote}</p>
      {blocked ? (
        <Alert tone={s.availability === 'not_available' ? 'danger' : 'warning'}>
          {s.availability === 'requires_authorization' ? 'Os termos desta fonte exigem autorização por escrito para uso automatizado. O app não coleta dados dela.' : 'Sem API pública e com bloqueio a acesso automatizado. O app não contorna proteções.'}
          {s.termsUrl && <> <ExtLink href={s.termsUrl}>termos</ExtLink></>}
        </Alert>
      ) : (
        <div className="stack">
          <div className="grid g3">
            <Stat sm label="Última sync" value={s.lastSyncAt ? timeAgo(s.lastSyncAt) : null} hint={s.lastSyncAt ? formatDateTime(s.lastSyncAt) : 'nunca'} />
            <Stat sm label="Próxima" value={s.enabled && s.kind !== 'local' ? (s.nextSyncAt ? timeAgo(s.nextSyncAt) : 'em breve') : null} hint={s.kind !== 'local' ? minutesLabel(s.syncIntervalMinutes) : 'tempo real'} />
            <Stat sm label="Registros" value={s.recordCount} hint={`desatualiza após ${s.staleAfterHours} h`} />
          </div>
          {s.readiness && <Alert tone="warning">{s.readiness}</Alert>}
          {s.lastError && s.status === 'error' && <Alert tone="danger" title={`Falhou${s.consecutiveFailures > 1 ? ` ${s.consecutiveFailures}× seguidas` : ''}`}>{s.lastError}</Alert>}
          {s.id === 'community_feed' && (
            <Field label="Repositório do feed (dono/nome)" hint="Formato documentado em docs/COMMUNITY_FEED.md. Jogadores sem fonte citada são ignorados.">
              <div className="row nowrap">
                <input className="input mono" value={repo} placeholder="ex.: minha-org/cs2-pro-configs" onChange={(e) => setRepo(e.target.value)} />
                <Button onClick={() => run('repo', () => setSetting('datasync.community_feed_repo', repo.trim()), 'Repositório salvo').then(onChange)} disabled={!repo.trim()}>Salvar</Button>
              </div>
            </Field>
          )}
          {s.hasAdapter && (
            <div className="row">
              <label className="check"><Toggle on={s.enabled} label={`Ativar ${s.name}`} onChange={(v) => run('en', () => api.sourceUpdate(s.id, v), v ? 'Fonte ativada' : 'Fonte desativada').then(onChange)} /> Sincronização automática</label>
              <select className="select" style={{ width: 160 }} aria-label="Frequência" value={s.syncIntervalMinutes} onChange={(e) => run('int', () => api.sourceUpdate(s.id, undefined, Number(e.target.value)), 'Frequência atualizada').then(onChange)}>
                {[...new Set([...INTERVALS, s.syncIntervalMinutes])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{minutesLabel(m)}</option>)}
              </select>
              <div className="topbar-spacer" />
              <Button variant="primary" icon={<RefreshCw size={14} className={busy === 'sync' ? 'spin' : ''} />} disabled={busy === 'sync' || !!s.readiness} onClick={sync}>Sincronizar agora</Button>
            </div>
          )}
          {s.termsUrl && <div className="tiny muted">Uso conforme os termos: <ExtLink href={s.termsUrl}>{s.termsUrl.replace(/^https:\/\//, '').slice(0, 60)}</ExtLink></div>}
        </div>
      )}
    </Card>
  );
}

function KeysCard() {
  const { state, reload } = useAsync(() => api.secretsStatus(), []);
  const [edit, setEdit] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const { busy, run } = useAction();
  const { confirm } = useUi();
  return (
    <Card title="Chaves de API" icon={<KeyRound size={16} />} sub="Guardadas no Gerenciador de Credenciais do Windows, nunca no banco nem em arquivos do app">
      <Async state={state} reload={reload}>
        {(keys) => (
          <div className="list">
            {keys.map((k) => {
              const info = KEY_INFO[k.name];
              return (
                <div key={k.name} className="list-item">
                  <div style={{ flex: 1 }}>
                    <div className="strong">{info?.label ?? k.name}</div>
                    <div className="small muted">{info?.help} {info && <ExtLink href={info.url}>obter chave</ExtLink>}</div>
                  </div>
                  {k.set ? <Badge tone="positive">configurada</Badge> : <Badge tone="neutral">não configurada</Badge>}
                  <Button size="sm" onClick={() => { setEdit(k.name); setValue(''); }}>{k.set ? 'Trocar' : 'Adicionar'}</Button>
                  {k.set && <Button size="sm" iconOnly variant="ghost" aria-label="Remover chave" icon={<Trash2 size={13} />} onClick={async () => { if (await confirm({ title: 'Remover chave', body: <p>Remover a chave {info?.label} do Cofre do Windows?</p>, danger: true, confirmLabel: 'Remover' })) { await run('del', () => api.secretDelete(k.name), 'Chave removida'); reload(); } }} />}
                </div>
              );
            })}
          </div>
        )}
      </Async>
      {edit && (
        <Modal title={`Chave: ${KEY_INFO[edit]?.label ?? edit}`} onClose={() => setEdit(null)} footer={<><Button onClick={() => setEdit(null)}>Cancelar</Button><Button variant="primary" loading={busy === 'save'} disabled={value.trim().length < 8} onClick={() => run('save', () => api.secretSet(edit, value), 'Chave salva no Cofre do Windows').then(() => { setEdit(null); setValue(''); reload(); })}>Salvar</Button></>}>
          <Field label="Valor da chave" hint="O valor não é exibido de novo nem registrado em logs."><input className="input mono" type="password" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
        </Modal>
      )}
    </Card>
  );
}

function History() {
  const runs = useAsync(() => api.syncRuns(undefined, 100), []);
  const changes = useAsync(() => api.fieldChanges(150), []);
  return (
    <div className="grid g2">
      <Card flush title="Execuções de sincronização">
        <Async state={runs.state} reload={runs.reload}>
          {(rows) => rows.length === 0 ? <p className="muted small" style={{ padding: 16 }}>Nenhuma sincronização executada ainda.</p> : (
            <div className="table-wrap" style={{ marginTop: 8, maxHeight: 560 }}>
              <table className="table">
                <thead><tr><th>Quando</th><th>Fonte</th><th>Status</th><th className="num">Novos</th><th className="num">Alterados</th></tr></thead>
                <tbody>{rows.map((r) => (
                  <tr key={r.id} title={r.error ?? undefined}>
                    <td className="small muted">{formatDateTime(r.startedAt)}<div className="tiny">{r.trigger === 'manual' ? 'manual' : r.trigger === 'startup' ? 'ao abrir' : 'agendada'}</div></td>
                    <td>{r.sourceName}</td>
                    <td><Badge tone={r.status === 'ok' ? 'positive' : r.status === 'error' ? 'danger' : 'warning'}>{r.status === 'ok' ? 'OK' : r.status === 'error' ? 'Erro' : r.status === 'running' ? 'Rodando' : 'Parcial'}</Badge>{r.error && <div className="tiny neg ellipsis" style={{ maxWidth: 220 }}>{r.error}</div>}</td>
                    <td className="num mono-num">{r.itemsCreated}</td><td className="num mono-num">{r.itemsUpdated}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </Async>
      </Card>
      <Card flush title="Mudanças detectadas" sub="Trocas de equipe, sensibilidade, DPI…">
        <Async state={changes.state} reload={changes.reload}>
          {(rows) => rows.length === 0 ? <p className="muted small" style={{ padding: 16 }}>Nenhuma mudança detectada ainda.</p> : (
            <div className="table-wrap" style={{ marginTop: 8, maxHeight: 560 }}>
              <table className="table">
                <thead><tr><th>Quando</th><th>Quem</th><th>Campo</th><th>Mudança</th></tr></thead>
                <tbody>{rows.map((h) => (
                  <tr key={h.id}><td className="small muted">{formatDateTime(h.changedAt)}</td><td className="strong">{h.entityName ?? `#${h.entityId}`}</td><td><span className="chip">{h.field}</span></td><td className="small"><span className="mono muted">{h.oldValue ?? '—'}</span> → <span className="mono">{h.newValue ?? '—'}</span></td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </Async>
      </Card>
    </div>
  );
}

export default function DataSync() {
  const { dataVersion, settings, setSetting } = useApp();
  const [tick, setTick] = useState(0);
  const [tab, setTab] = useState<'sources' | 'history' | 'keys'>('sources');
  const { state, reload } = useAsync(() => api.listDataSources(), [dataVersion, tick]);
  const { busy, run } = useAction();
  const auto = settings['datasync.auto'] !== false;
  return (
    <div className="page">
      <PageHeader eyebrow="Sistema" title="Central Data Sync"
        desc="De onde vêm os dados do app, quando foram atualizados e o que mudou. Só fontes oficiais, abertas ou autorizadas: nada de scraping."
        actions={<>
          <label className="check"><Toggle on={auto} label="Sincronização automática" onChange={(v) => setSetting('datasync.auto', v)} /> Automática</label>
          <Button icon={<Database size={15} />} loading={busy === 'cache'} onClick={() => run('cache', () => api.cacheClear(), (n) => `${n} resposta(s) em cache removida(s)`)}>Limpar cache</Button>
        </>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'sources', label: 'Fontes' }, { id: 'history', label: 'Histórico' }, { id: 'keys', label: 'Chaves de API' }]} />
      {tab === 'sources' && (
        <Async state={state} reload={reload}>
          {(sources) => (
            <>
              <div className="grid g4">
                <Card><Stat label="Fontes ativas" value={sources.filter((s) => s.enabled).length} hint={`de ${sources.length}`} /></Card>
                <Card><Stat label="Com erro" value={sources.filter((s) => s.status === 'error').length} /></Card>
                <Card><Stat label="Registros" value={sources.reduce((a, s) => a + s.recordCount, 0)} hint="vindos de fontes externas" /></Card>
                <Card><Stat label="Última atualização" value={(() => { const t = sources.map((s) => s.lastSuccessAt).filter(Boolean).sort().pop(); return t ? timeAgo(t) : null; })()} /></Card>
              </div>
              <div className="grid g2">{sources.map((s) => <SourceCard key={s.id} s={s} onChange={() => setTick((t) => t + 1)} />)}</div>
              <Alert tone="info"><ShieldAlert size={14} style={{ verticalAlign: -2 }} /> Selos: <b>Verificado</b> = confirmado na fonte dentro do prazo; <b>Desatualizado</b> = passou do prazo sem nova confirmação; <b>DEMONSTRATIVO</b> = fictício; <b>Seu dado</b> = informado por você.</Alert>
            </>
          )}
        </Async>
      )}
      {tab === 'history' && <History />}
      {tab === 'keys' && <KeysCard />}
    </div>
  );
}
