import { Archive, Bell, Cpu, Download, FlaskConical, FolderOpen, HardDriveDownload, Info, RotateCcw } from 'lucide-react';
import { open, save } from '@tauri-apps/plugin-dialog';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { useApp } from '@/app/AppContext';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Alert, Async, Button, Card, Field, PageHeader, Toggle, useAction, useUi } from '@/ui';
import { ChangesHistory } from './Optimizer';
import { useUpdater } from '@/app/Updater';

export default function SettingsPage() {
  const { settings, setSetting } = useApp();
  const info = useAsync(() => api.appInfo(), []);
  const { busy, run } = useAction();
  const { confirm, toast } = useUi();
  const set = (k: string, v: unknown) => setSetting(k, v).catch((e: Error) => toast('error', 'Não foi possível salvar', e.message));
  const demoLoaded = settings['ui.demo_loaded'] === true;
  const upd = useUpdater();

  const backup = async () => {
    const path = await save({ defaultPath: `cs2-companion-backup-${new Date().toISOString().slice(0, 10)}.db`, filters: [{ name: 'Backup', extensions: ['db'] }] });
    if (path) await run('backup', () => api.backupDatabase(path), 'Backup criado');
  };
  const restore = async () => {
    const path = await open({ multiple: false, filters: [{ name: 'Backup', extensions: ['db'] }] });
    if (typeof path !== 'string') return;
    if (await confirm({ title: 'Restaurar backup', danger: true, confirmLabel: 'Agendar restauração', body: <p>O backup substitui todos os dados atuais na próxima vez que o app abrir. O banco atual é guardado como <span className="mono">companion.db.bak</span>.</p> })) {
      await run('restore', () => api.restoreDatabase(path), 'Restauração agendada: feche e abra o app');
    }
  };

  return (
    <div className="page">
      <PageHeader eyebrow="Você" title="Configurações" />
      <div className="grid g2">
        <Card title="Dados e sincronização" icon={<Bell size={16} />}>
          <div className="stack">
            <label className="check"><Toggle on={settings['datasync.auto'] !== false} label="Sincronização automática" onChange={(v) => set('datasync.auto', v)} /> Sincronizar fontes automaticamente</label>
            <label className="check"><Toggle on={settings['cs2.demo_auto_import'] !== false} label="Importar demos" onChange={(v) => set('cs2.demo_auto_import', v)} /> Importar sozinho as demos novas da pasta do CS2</label>
            <label className="check"><Toggle on={settings['notifications.sync_errors'] !== false} label="Avisar falhas" onChange={(v) => set('notifications.sync_errors', v)} /> Notificar falhas de sincronização</label>
          </div>
        </Card>
        <Card title="Monitor de hardware" icon={<Cpu size={16} />}>
          <div className="grid g2">
            <Field label="Intervalo de leitura">
              <select className="select" value={Number(settings['hardware.sample_interval_s'] ?? 2)} onChange={(e) => set('hardware.sample_interval_s', Number(e.target.value))}>
                {[1, 2, 5, 10].map((s) => <option key={s} value={s}>{s} s</option>)}
              </select>
            </Field>
            <Field label="Guardar histórico por">
              <select className="select" value={Number(settings['hardware.retention_days'] ?? 7)} onChange={(e) => set('hardware.retention_days', Number(e.target.value))}>
                {[1, 7, 30, 90].map((d) => <option key={d} value={d}>{d} dia(s)</option>)}
              </select>
            </Field>
          </div>
        </Card>
        <Card title="Backup e restauração" icon={<Archive size={16} />}>
          <div className="stack">
            <p className="small muted">Inclui configs, miras, partidas, metas, estratégias e histórico. Chaves de API ficam no Cofre do Windows e não entram no backup.</p>
            <div className="row">
              <Button icon={<HardDriveDownload size={15} />} loading={busy === 'backup'} onClick={backup}>Criar backup</Button>
              <Button icon={<RotateCcw size={15} />} loading={busy === 'restore'} onClick={restore}>Restaurar…</Button>
            </div>
          </div>
        </Card>
        <Card title="Dados de demonstração" icon={<FlaskConical size={16} />}>
          <div className="stack">
            <p className="small muted">Jogadores, partidas e mira fictícios para conhecer o app. Ficam marcados como DEMONSTRATIVO e não contam para metas ou conquistas.</p>
            <div className="row">
              <Button loading={busy === 'demo'} onClick={() => run('demo', () => api.demoLoad(), 'Dados demonstrativos carregados').then(() => set('ui.demo_loaded', true))}>{demoLoaded ? 'Recarregar' : 'Carregar'}</Button>
              <Button variant="danger" loading={busy === 'clear'} onClick={() => run('clear', () => api.demoClear(), 'Dados demonstrativos removidos').then(() => set('ui.demo_loaded', false))}>Remover todos</Button>
            </div>
          </div>
        </Card>
        <Card title="Atualizações" icon={<Download size={16} />}>
          <div className="stack">
            <label className="check"><Toggle on={settings['updates.auto_check'] !== false} label="Procurar atualizações" onChange={(v) => set('updates.auto_check', v)} /> Procurar novas versões ao abrir o app</label>
            <label className="check"><Toggle on={settings['updates.auto_install'] !== false} label="Instalar sozinho" onChange={(v) => set('updates.auto_install', v)} /> Instalar sozinho (exceto com o CS2 aberto)</label>
            <p className="small muted">
              {upd.status.kind === 'checking' && 'Procurando…'}
              {upd.status.kind === 'none' && 'Você está na versão mais recente.'}
              {upd.status.kind === 'available' && `Versão ${upd.status.update.version} disponível.`}
              {upd.status.kind === 'downloading' && `Baixando a versão ${upd.status.version}…`}
              {upd.status.kind === 'error' && `Não foi possível verificar: ${upd.status.message}`}
              {upd.status.kind === 'idle' && 'O app instala só atualizações assinadas pelo projeto.'}
            </p>
            <div className="row">
              {upd.status.kind === 'available'
                ? <Button variant="primary" icon={<Download size={14} />} onClick={() => void upd.install()}>Atualizar para {upd.status.update.version}</Button>
                : <Button loading={upd.status.kind === 'checking'} disabled={upd.status.kind === 'downloading'} onClick={() => void upd.checkNow()}>Procurar agora</Button>}
            </div>
          </div>
        </Card>
        <Card title="Sobre" icon={<Info size={16} />} className="span2">
          <Async state={info.state} reload={info.reload}>
            {(i) => (
              <div className="stack">
                <dl className="kv">
                  <dt>Versão</dt><dd>{i.version}</dd>
                  <dt>Esquema do banco</dt><dd>v{i.schemaVersion}</dd>
                  <dt>Pasta de dados</dt><dd className="mono small">{i.dataDir}</dd>
                </dl>
                <div className="row"><Button size="sm" icon={<FolderOpen size={14} />} onClick={() => revealItemInDir(i.dbPath).catch(() => {})}>Abrir pasta de dados</Button></div>
              </div>
            )}
          </Async>
          <Alert tone="info">CS2 Companion é um app independente, sem vínculo com a Valve. Counter-Strike é marca da Valve Corporation.</Alert>
        </Card>
      </div>
      <ChangesHistory />
    </div>
  );
}
