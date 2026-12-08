import { Fragment, useMemo, useState } from 'react';
import { BarChart3, Cpu, FileUp, HardDrive, History, Lightbulb, MemoryStick, Plus, RotateCcw, ShieldCheck, Trash2, Zap } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { open } from '@tauri-apps/plugin-dialog';
import { useApp } from '@/app/AppContext';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Alert, Async, Button, Card, Empty, Field, Modal, PageHeader, Segmented, Stat, Tabs, Toggle, useAction, useUi } from '@/ui';
import { formatDateTime, num } from '@/utils/format';
import type { Action, Diagnostics, Game, PerfProfile } from '@/types/models';

const tip = { contentStyle: { background: '#1b1e2b', border: '1px solid #252938', borderRadius: 8, fontSize: 12 } };
const axis = { tick: { fill: '#9295a5', fontSize: 11 }, axisLine: false, tickLine: false } as const;
const GPU_PREF = ['Padrão do Windows', 'Economia de energia', 'Alto desempenho'];
const KIND_LABEL: Record<string, string> = { cs2_cfg: 'Config do CS2', cs2_autoexec: 'autoexec.cfg', cs2_gsi: 'Integração GSI', power_plan: 'Plano de energia', game_mode: 'Modo de Jogo', gpu_preference: 'Preferência de GPU', startup_app: 'Inicialização', other: 'Outro' };

/** Explicação mostrada antes de confirmar cada ajuste. */
function describe(a: Action, d?: Diagnostics | null): { title: string; body: string } {
  switch (a.type) {
    case 'power_plan': {
      const name = d?.powerPlans.find((p) => p.guid === a.guid)?.name ?? a.guid;
      return { title: `Ativar o plano de energia “${name}”`, body: 'Troca o plano de energia do Windows (powercfg). Planos de desempenho mantêm o clock da CPU alto e aumentam o consumo e a temperatura. O plano atual fica registrado para desfazer.' };
    }
    case 'game_mode':
      return { title: `${a.enabled ? 'Ligar' : 'Desligar'} o Modo de Jogo do Windows`, body: 'Altera a opção do Windows que prioriza o jogo em primeiro plano. Afeta apenas a sua conta de usuário; o valor anterior fica registrado.' };
    case 'gpu_preference':
      return { title: `Preferência de GPU: ${GPU_PREF[a.pref] ?? a.pref}`, body: `Define qual placa de vídeo o Windows usa para ${a.exe.split(/[\\/]/).pop()}. Mesma opção de Configurações → Sistema → Tela → Gráficos.` };
    case 'startup_app':
      return { title: `${a.enabled ? 'Reativar' : 'Desativar'} “${a.name}” na inicialização`, body: 'Funciona como o Gerenciador de Tarefas: o programa continua instalado e a entrada não é apagada; só deixa (ou volta) de abrir com o Windows.' };
  }
}

function useApply() {
  const { confirm } = useUi();
  const { busy, run } = useAction();
  const apply = async (a: Action, d: Diagnostics | null | undefined, after: () => void) => {
    const info = describe(a, d);
    const ok = await confirm({
      title: info.title, confirmLabel: 'Aplicar',
      body: <div className="stack tight"><p>{info.body}</p><Alert tone="info">Reversível em Desempenho → Histórico. Nenhum ganho de FPS é prometido: meça antes e depois na aba Medições.</Alert></div>,
    });
    if (!ok) return;
    if (await run('apply', () => api.applyAction(a), 'Ajuste aplicado')) after();
  };
  return { apply, busy };
}

function Overview() {
  const { hw } = useApp();
  const st = useAsync(() => api.hwStatic(), []);
  const diag = useAsync(() => api.diagnostics(), []);
  const [range, setRange] = useState<'60' | '360' | '1440'>('60');
  const hist = useAsync(() => api.hwHistory(Number(range)), [range]);
  const { apply, busy } = useApply();
  return (
    <div className="stack">
      <div className="grid g4">
        <Card><Stat label="CPU" value={hw ? num(hw.cpuPct) : null} suffix="%" hint="uso total agora" /></Card>
        <Card><Stat label="GPU (3D)" value={hw?.gpuPct != null ? num(hw.gpuPct) : null} suffix={hw?.gpuPct != null ? '%' : ''} hint={hw?.gpuMemUsedMb != null ? `${num(hw.gpuMemUsedMb / 1024, 1)} GB de VRAM em uso` : 'contador do Windows'} /></Card>
        <Card><Stat label="Memória" value={hw ? num(hw.ramPct) : null} suffix="%" hint={hw ? `${num(hw.ramUsedMb / 1024, 1)} GB em uso` : undefined} /></Card>
        <Card><Stat label="Temperatura GPU" value={hw?.gpuTemp != null ? num(hw.gpuTemp) : null} suffix={hw?.gpuTemp != null ? '°C' : ''} hint={hw?.gpuTemp == null ? 'sensor não disponível nesta GPU' : 'NVIDIA NVML'} /></Card>
      </div>
      <div className="grid g2">
        <Card title="Seu computador" icon={<Cpu size={16} />}>
          <Async state={st.state} reload={st.reload}>
            {(s) => (
              <dl className="kv">
                <dt>Processador</dt><dd>{s.cpuName} <span className="muted">({s.cpuCores ?? '?'} núcleos / {s.cpuThreads} threads)</span></dd>
                <dt>Memória</dt><dd>{num(s.ramTotalMb / 1024, 1)} GB</dd>
                {s.gpus.map((g, i) => <Fragment key={i}><dt>Placa de vídeo {s.gpus.length > 1 ? i + 1 : ''}</dt><dd>{g.name}{g.vramMb ? <span className="muted"> · {num(g.vramMb / 1024, 1)} GB</span> : null}{g.driverVersion ? <span className="muted"> · driver {g.driverVersion}</span> : null}</dd></Fragment>)}
                <dt>Sistema</dt><dd>{s.os}</dd>
                {s.disks.map((d) => <Fragment key={d.mount}><dt>Disco {d.mount}</dt><dd>{d.kind} · {num(d.freeGb)} GB livres de {num(d.totalGb)} GB</dd></Fragment>)}
                <dt>Sensores</dt><dd className="small muted">CPU temp.: {s.cpuTempAvailable ? 'sim' : 'não disponível sem driver de terceiros'} · GPU temp.: {s.gpuTempAvailable ? 'sim' : 'não (só NVIDIA via NVML)'}</dd>
              </dl>
            )}
          </Async>
        </Card>
        <Card title="Uso ao longo do tempo" icon={<BarChart3 size={16} />} right={<Segmented value={range} onChange={setRange} options={[{ id: '60', label: '1 h' }, { id: '360', label: '6 h' }, { id: '1440', label: '24 h' }]} />}>
          <Async state={hist.state} reload={hist.reload}>
            {(rows) => rows.length < 2 ? <p className="muted small">O histórico começa a ser gravado com o app aberto (1 amostra a cada ~10 s).</p> : (
              <div className="chart-box">
                <ResponsiveContainer>
                  <AreaChart data={rows.map((r) => ({ ...r, t: new Date(r.ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) }))} margin={{ left: -20, right: 6, top: 6 }}>
                    <CartesianGrid stroke="#1f2231" vertical={false} />
                    <XAxis dataKey="t" {...axis} minTickGap={36} />
                    <YAxis domain={[0, 100]} {...axis} />
                    <Tooltip {...tip} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Area dataKey="cpuPct" name="CPU %" stroke="#ff5722" fill="#ff572222" strokeWidth={1.5} isAnimationActive={false} />
                    <Area dataKey="gpuPct" name="GPU %" stroke="#00e676" fill="#00e67614" strokeWidth={1.5} isAnimationActive={false} />
                    <Area dataKey="ramPct" name="RAM %" stroke="#7c8cff" fill="transparent" strokeWidth={1.5} isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </Async>
        </Card>
      </div>
      <Card title="Diagnóstico" icon={<Lightbulb size={16} />} sub="Sugestões a partir do estado atual do Windows. Nada é alterado sem a sua confirmação.">
        <Async state={diag.state} reload={diag.reload}>
          {(d) => (
            <div className="stack">
              {d.suggestions.length === 0 ? <Alert tone="success">Nenhuma sugestão: as opções verificadas já estão em bom estado.</Alert> : d.suggestions.map((s) => (
                <div key={s.id} className="row nowrap" style={{ alignItems: 'flex-start', padding: '10px 0', borderBottom: '1px solid #1c1f2c' }}>
                  <Zap size={16} color="#ff5722" style={{ marginTop: 2, flex: 'none' }} />
                  <div style={{ flex: 1 }}><div className="strong">{s.title}</div><div className="small muted">{s.detail}</div></div>
                  {s.action && <Button size="sm" variant="primary" loading={busy === 'apply'} onClick={() => apply(s.action!, d, diag.reload)}>Aplicar…</Button>}
                </div>
              ))}
              <div className="grid g3">
                <Field label="Plano de energia">
                  <select className="select" value={d.powerPlans.find((p) => p.active)?.guid ?? ''} onChange={(e) => apply({ type: 'power_plan', guid: e.target.value }, d, diag.reload)}>
                    {d.powerPlans.map((p) => <option key={p.guid} value={p.guid}>{p.name}{p.active ? ' (ativo)' : ''}</option>)}
                  </select>
                </Field>
                <Field label="Modo de Jogo do Windows">
                  <div className="row" style={{ height: 34 }}><Toggle on={d.gameMode} label="Modo de Jogo" onChange={(v) => apply({ type: 'game_mode', enabled: v }, d, diag.reload)} /><span className="small muted">{d.gameMode ? 'ligado' : 'desligado'}</span></div>
                </Field>
                <Field label="GPU para o CS2" hint={!d.cs2Exe ? 'CS2 não encontrado' : undefined}>
                  <select className="select" disabled={!d.cs2Exe} value={d.cs2GpuPreference ?? 0} onChange={(e) => d.cs2Exe && apply({ type: 'gpu_preference', exe: d.cs2Exe, pref: Number(e.target.value) }, d, diag.reload)}>
                    {GPU_PREF.map((l, i) => <option key={l} value={i}>{l}</option>)}
                  </select>
                </Field>
              </div>
              <p className="small muted">Agendamento de GPU acelerado por hardware (HAGS): {d.hags == null ? 'não suportado ou não informado' : d.hags ? 'ligado' : 'desligado'}. Só leitura: alterar exige administrador e reinício (Configurações → Sistema → Tela → Gráficos).</p>
            </div>
          )}
        </Async>
      </Card>
    </div>
  );
}

function Processes() {
  const [byMem, setByMem] = useState(true);
  const [tick, setTick] = useState(0);
  const { state, reload } = useAsync(() => api.hwProcesses(byMem, 40), [byMem, tick]);
  return (
    <Card flush title="Processos" icon={<MemoryStick size={16} />} sub="Os 40 que mais usam recursos agora" right={<><Segmented value={byMem ? 'mem' : 'cpu'} onChange={(v) => setByMem(v === 'mem')} options={[{ id: 'mem', label: 'Memória' }, { id: 'cpu', label: 'CPU' }]} /><Button size="sm" onClick={() => setTick((t) => t + 1)}>Atualizar</Button></>}>
      <Async state={state} reload={reload}>
        {(rows) => (
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table className="table">
              <thead><tr><th>Processo</th><th className="num">PID</th><th className="num">CPU</th><th className="num">Memória</th></tr></thead>
              <tbody>{rows.map((p) => <tr key={p.pid}><td className="strong">{p.name}</td><td className="num muted mono-num">{p.pid}</td><td className="num mono-num">{num(p.cpuPct, 1)}%</td><td className="num mono-num">{num(p.memoryMb)} MB</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Async>
      <p className="small muted" style={{ padding: '10px 16px' }}>O app não encerra processos: feche pelo próprio programa ou pelo Gerenciador de Tarefas.</p>
    </Card>
  );
}

function Startup() {
  const { state, reload } = useAsync(() => api.diagnostics(), []);
  const { apply } = useApply();
  return (
    <Card flush title="Programas na inicialização" icon={<HardDrive size={16} />} sub="Desativar não desinstala nem apaga nada">
      <Async state={state} reload={reload}>
        {(d) => (
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table className="table">
              <thead><tr><th>Programa</th><th>Comando</th><th>Escopo</th><th>Abre com o Windows</th></tr></thead>
              <tbody>{d.startupApps.map((a) => (
                <tr key={`${a.scope}-${a.name}`}>
                  <td className="strong">{a.name}</td>
                  <td className="small muted mono" style={{ maxWidth: 420 }}><div className="ellipsis" title={a.command}>{a.command}</div></td>
                  <td className="small">{a.scope === 'user' ? 'Seu usuário' : 'Todos (somente leitura)'}</td>
                  <td><Toggle on={a.enabled} disabled={!a.canToggle} label={`Inicialização de ${a.name}`} onChange={(v) => apply({ type: 'startup_app', name: a.name, enabled: v }, d, reload)} /></td>
                </tr>
              ))}</tbody>
            </table>
            {d.startupApps.length === 0 && <Empty title="Nenhum programa na inicialização" />}
          </div>
        )}
      </Async>
    </Card>
  );
}

function ProfileModal({ initial, games, diag, onClose, onSaved }: { initial: PerfProfile | null; games: Game[]; diag: Diagnostics | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(initial?.name ?? 'Competitivo');
  const [desc, setDesc] = useState(initial?.description ?? '');
  const [gameId, setGameId] = useState<number | ''>(initial?.gameId ?? games.find((g) => g.slug === 'cs2')?.id ?? '');
  const has = (t: Action['type']) => initial?.actions.find((a) => a.type === t);
  const hp = diag?.powerPlans.find((p) => p.name === 'Alto desempenho' || p.name === 'Desempenho máximo');
  const [power, setPower] = useState<string>((has('power_plan') as { guid: string } | undefined)?.guid ?? hp?.guid ?? '');
  const [usePower, setUsePower] = useState(!!has('power_plan') || !initial);
  const [useGame, setUseGame] = useState(!!has('game_mode') || !initial);
  const [useGpu, setUseGpu] = useState(!!has('gpu_preference'));
  const { busy, run } = useAction();
  const actions: Action[] = [
    ...(usePower && power ? [{ type: 'power_plan' as const, guid: power }] : []),
    ...(useGame ? [{ type: 'game_mode' as const, enabled: true }] : []),
    ...(useGpu && diag?.cs2Exe ? [{ type: 'gpu_preference' as const, exe: diag.cs2Exe, pref: 2 }] : []),
  ];
  const submit = () => run('save', () => api.profileSave({ id: initial?.id, name, description: desc || null, gameId: gameId === '' ? null : gameId, actions }), 'Perfil salvo').then((id) => { if (id) { onSaved(); onClose(); } });
  return (
    <Modal title={initial ? 'Editar perfil' : 'Novo perfil de desempenho'} onClose={onClose} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" disabled={!actions.length || !name.trim()} loading={busy === 'save'} onClick={submit}>Salvar</Button></>}>
      <div className="grid g2">
        <Field label="Nome"><input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Jogo"><select className="select" value={gameId} onChange={(e) => setGameId(e.target.value === '' ? '' : Number(e.target.value))}><option value="">Qualquer jogo</option>{games.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
      </div>
      <Field label="Descrição"><input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
      <div className="stack tight">
        <div className="strong small">Ações (todas reversíveis)</div>
        <label className="check"><Toggle on={usePower} onChange={setUsePower} label="Plano de energia" /> Plano de energia:
          <select className="select" style={{ width: 220 }} disabled={!usePower} value={power} onChange={(e) => setPower(e.target.value)}>{diag?.powerPlans.map((p) => <option key={p.guid} value={p.guid}>{p.name}</option>)}</select>
        </label>
        <label className="check"><Toggle on={useGame} onChange={setUseGame} label="Modo de Jogo" /> Ligar o Modo de Jogo do Windows</label>
        <label className="check"><Toggle on={useGpu} onChange={setUseGpu} disabled={!diag?.cs2Exe} label="GPU de alto desempenho" /> CS2 na GPU de alto desempenho {!diag?.cs2Exe && <span className="tiny muted">(CS2 não encontrado)</span>}</label>
      </div>
    </Modal>
  );
}

function Profiles() {
  const prof = useAsync(() => api.profiles(), []);
  const games = useAsync(() => api.games(), []);
  const diag = useAsync(() => api.diagnostics(), []);
  const [edit, setEdit] = useState<PerfProfile | null | undefined>(undefined);
  const { confirm } = useUi();
  const { busy, run } = useAction();
  const applyP = async (p: PerfProfile) => {
    const ok = await confirm({ title: `Aplicar o perfil “${p.name}”`, confirmLabel: 'Aplicar perfil', body: <div className="stack tight"><p>Serão aplicadas {p.actions.length} ação(ões):</p><ul className="small">{p.actions.map((a, i) => <li key={i}>{describe(a, diag.state.status === 'ok' ? diag.state.data : null).title}</li>)}</ul><Alert tone="info">Tudo pode ser desfeito com “Reverter perfil”.</Alert></div> });
    if (!ok) return;
    const r = await run('apply', () => api.profileApply(p.id));
    if (r) { await confirm({ title: 'Perfil aplicado', confirmLabel: 'OK', body: <div><p>{r.applied.length} ação(ões) aplicada(s).</p>{r.errors.length > 0 && <Alert tone="warning" title="Algumas ações falharam">{r.errors.join(' · ')}</Alert>}</div> }); prof.reload(); }
  };
  return (
    <div className="stack">
      <div className="row"><p className="muted small" style={{ flex: 1 }}>Perfis agrupam ajustes para aplicar de uma vez antes de jogar e desfazer depois.</p><Button variant="primary" icon={<Plus size={15} />} onClick={() => setEdit(null)}>Novo perfil</Button></div>
      <Async state={prof.state} reload={prof.reload}>
        {(list) => list.length === 0 ? <Card><Empty icon={<ShieldCheck size={20} />} title="Nenhum perfil criado">Ex.: “Competitivo” com plano Alto desempenho e Modo de Jogo ligado.</Empty></Card> : (
          <div className="grid g2">
            {list.map((p) => (
              <Card key={p.id} title={p.name} sub={`${p.gameName ?? 'Qualquer jogo'} · ${p.actions.length} ação(ões)`} right={p.activeChanges > 0 ? <span className="pill"><span className="dot on" /> ativo</span> : undefined}>
                {p.description && <p className="small muted" style={{ marginBottom: 8 }}>{p.description}</p>}
                <ul className="small" style={{ margin: '0 0 12px', paddingLeft: 18 }}>{p.actions.map((a, i) => <li key={i}>{describe(a, diag.state.status === 'ok' ? diag.state.data : null).title}</li>)}</ul>
                <div className="row">
                  <Button size="sm" variant="primary" loading={busy === 'apply'} onClick={() => applyP(p)}>Aplicar</Button>
                  <Button size="sm" icon={<RotateCcw size={13} />} disabled={!p.activeChanges} onClick={async () => { await run('rev', () => api.profileRevert(p.id), (n) => `${n} alteração(ões) desfeita(s)`); prof.reload(); }}>Reverter perfil</Button>
                  <Button size="sm" onClick={() => setEdit(p)}>Editar</Button>
                  <Button size="sm" iconOnly variant="ghost" aria-label="Excluir perfil" icon={<Trash2 size={13} />} onClick={async () => { if (await confirm({ title: 'Excluir perfil', body: <p>As alterações já aplicadas continuam no histórico e podem ser desfeitas lá.</p>, danger: true, confirmLabel: 'Excluir' })) { await run('del', () => api.profileDelete(p.id)); prof.reload(); } }} />
                </div>
              </Card>
            ))}
          </div>
        )}
      </Async>
      {edit !== undefined && <ProfileModal initial={edit} games={games.state.status === 'ok' ? games.state.data : []} diag={diag.state.status === 'ok' ? diag.state.data : null} onClose={() => setEdit(undefined)} onSaved={prof.reload} />}
    </div>
  );
}

function Benchmarks() {
  const games = useAsync(() => api.games(), []);
  const profs = useAsync(() => api.profiles(), []);
  const list = useAsync(() => api.benchmarks(), []);
  const [form, setForm] = useState<{ label: string; gameId: number | ''; profileId: number | '' } | null>(null);
  const [cmp, setCmp] = useState<number[]>([]);
  const { busy, run } = useAction();
  const importCsv = async () => {
    if (!form || form.gameId === '') return;
    const path = await open({ multiple: false, filters: [{ name: 'CSV (PresentMon/CapFrameX)', extensions: ['csv'] }] });
    if (typeof path !== 'string') return;
    const id = await run('imp', () => api.benchmarkImport(path, form.label, form.gameId as number, form.profileId === '' ? null : form.profileId), 'Medição importada');
    if (id) { setForm(null); list.reload(); }
  };
  const chosen = useMemo(() => (list.state.status === 'ok' ? list.state.data.filter((b) => cmp.includes(b.id)) : []), [list.state, cmp]);
  return (
    <div className="stack">
      <Alert tone="info" title="Como medir de verdade">
        Grave uma captura com o <b>PresentMon</b> (Intel, gratuito) ou <b>CapFrameX</b> jogando a mesma cena por 60–120 s, antes e depois de um ajuste. Importe os dois CSVs aqui e compare FPS médio e 1% low. O app não estima FPS.
      </Alert>
      <div className="row"><div style={{ flex: 1 }} /><Button variant="primary" icon={<FileUp size={15} />} onClick={() => setForm({ label: 'Antes', gameId: games.state.status === 'ok' ? games.state.data.find((g) => g.slug === 'cs2')?.id ?? '' : '', profileId: '' })}>Importar captura</Button></div>
      <Async state={list.state} reload={list.reload}>
        {(rows) => rows.length === 0 ? <Card><Empty icon={<BarChart3 size={20} />} title="Nenhuma medição importada" /></Card> : (
          <>
            <Card flush title="Medições" sub="Selecione duas ou mais para comparar">
              <div className="table-wrap" style={{ marginTop: 8 }}>
                <table className="table">
                  <thead><tr><th /><th>Nome</th><th>Jogo</th><th>Perfil</th><th className="num">FPS médio</th><th className="num">1% low</th><th className="num">0,1% low</th><th className="num">Frametime</th><th className="num">Duração</th><th>Data</th><th /></tr></thead>
                  <tbody>{rows.map((b) => (
                    <tr key={b.id} className={cmp.includes(b.id) ? 'selected' : ''}>
                      <td><input type="checkbox" aria-label="Comparar" checked={cmp.includes(b.id)} onChange={() => setCmp((c) => c.includes(b.id) ? c.filter((x) => x !== b.id) : [...c, b.id])} style={{ accentColor: 'var(--primary)' }} /></td>
                      <td className="strong">{b.label}</td><td>{b.gameName}</td><td className="muted">{b.profileName ?? '—'}</td>
                      <td className="num mono-num strong">{num(b.avgFps, 1)}</td><td className="num mono-num">{num(b.p1LowFps, 1)}</td><td className="num mono-num">{num(b.p01LowFps, 1)}</td>
                      <td className="num mono-num">{num(b.frametimeMs, 2)} ms</td><td className="num mono-num">{b.durationS}s</td>
                      <td className="small muted">{formatDateTime(b.startedAt)} · {b.tool}</td>
                      <td><Button size="sm" iconOnly variant="ghost" aria-label="Excluir" icon={<Trash2 size={13} />} onClick={async () => { await run('del', () => api.benchmarkDelete(b.id)); list.reload(); }} /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </Card>
            {chosen.length >= 2 && (
              <Card title="Comparação antes × depois">
                <div className="chart-box">
                  <ResponsiveContainer>
                    <BarChart data={chosen.map((b) => ({ name: b.label, avg: b.avgFps, low: b.p1LowFps }))} margin={{ left: -14, top: 6 }}>
                      <CartesianGrid stroke="#1f2231" vertical={false} />
                      <XAxis dataKey="name" {...axis} /><YAxis {...axis} /><Tooltip {...tip} cursor={{ fill: '#ffffff08' }} /><Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="avg" name="FPS médio" fill="#ff5722" radius={[6, 6, 0, 0]} /><Bar dataKey="low" name="1% low" fill="#00e676" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="row small">
                  {chosen.slice(1).map((b) => {
                    const base = chosen[0]!; const d = ((b.avgFps - base.avgFps) / base.avgFps) * 100;
                    return <span key={b.id} className="chip">{b.label} vs {base.label}: <b className={d >= 0 ? 'pos' : 'neg'}>{d >= 0 ? '+' : ''}{num(d, 1)}%</b> FPS médio</span>;
                  })}
                </div>
                <p className="tiny muted" style={{ marginTop: 8 }}>Diferenças abaixo de ~3% costumam estar dentro da variação normal entre capturas.</p>
              </Card>
            )}
          </>
        )}
      </Async>
      {form && (
        <Modal title="Importar captura de FPS" onClose={() => setForm(null)} footer={<><Button onClick={() => setForm(null)}>Cancelar</Button><Button variant="primary" loading={busy === 'imp'} disabled={!form.label.trim() || form.gameId === ''} onClick={importCsv}>Escolher CSV…</Button></>}>
          <Field label="Nome da medição"><input className="input" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Ex.: Antes, Com perfil competitivo" /></Field>
          <Field label="Jogo"><select className="select" value={form.gameId} onChange={(e) => setForm({ ...form, gameId: e.target.value === '' ? '' : Number(e.target.value) })}><option value="">Selecione</option>{games.state.status === 'ok' && games.state.data.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
          <Field label="Perfil ativo durante a captura"><select className="select" value={form.profileId} onChange={(e) => setForm({ ...form, profileId: e.target.value === '' ? '' : Number(e.target.value) })}><option value="">Nenhum</option>{profs.state.status === 'ok' && profs.state.data.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        </Modal>
      )}
    </div>
  );
}

export function ChangesHistory() {
  const { state, reload } = useAsync(() => api.changes(200), []);
  const { confirm } = useUi();
  const { busy, run } = useAction();
  return (
    <Card flush title="Histórico de alterações" icon={<History size={16} />} sub="Tudo o que o app mudou no Windows e no CS2, com o valor anterior">
      <Async state={state} reload={reload}>
        {(rows) => rows.length === 0 ? <Empty title="Nenhuma alteração feita pelo app" /> : (
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table className="table">
              <thead><tr><th>Quando</th><th>Tipo</th><th>Descrição</th><th>Estado</th><th /></tr></thead>
              <tbody>{rows.map((c) => (
                <tr key={c.id}>
                  <td className="small muted">{formatDateTime(c.appliedAt)}</td>
                  <td><span className="chip">{KIND_LABEL[c.kind] ?? c.kind}</span></td>
                  <td><div>{c.description}</div><div className="tiny muted mono ellipsis" style={{ maxWidth: 480 }} title={c.target}>{c.target}</div></td>
                  <td>{c.revertedAt ? <span className="small muted">desfeita {formatDateTime(c.revertedAt)}</span> : <span className="small pos">ativa</span>}</td>
                  <td>{!c.revertedAt && c.kind !== 'other' && <Button size="sm" icon={<RotateCcw size={13} />} loading={busy === `r${c.id}`} onClick={async () => {
                    if (await confirm({ title: 'Desfazer alteração', body: <p>Restaurar o estado anterior de: <b>{c.description}</b>?</p>, confirmLabel: 'Desfazer' })) { await run(`r${c.id}`, () => api.revertChange(c.id), 'Alteração desfeita'); reload(); }
                  }}>Desfazer</Button>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Async>
    </Card>
  );
}

export default function Optimizer() {
  const [tab, setTab] = useState<'overview' | 'processes' | 'startup' | 'profiles' | 'bench' | 'history'>('overview');
  return (
    <div className="page">
      <PageHeader eyebrow="Sistema" title="Desempenho" desc="Monitoramento em tempo real e ajustes seguros do Windows. Cada mudança é explicada, pede confirmação e pode ser desfeita. Sem promessas de FPS: meça." />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'overview', label: 'Visão geral' }, { id: 'processes', label: 'Processos' }, { id: 'startup', label: 'Inicialização' },
        { id: 'profiles', label: 'Perfis' }, { id: 'bench', label: 'Medições de FPS' }, { id: 'history', label: 'Histórico' },
      ]} />
      {tab === 'overview' && <Overview />}
      {tab === 'processes' && <Processes />}
      {tab === 'startup' && <Startup />}
      {tab === 'profiles' && <Profiles />}
      {tab === 'bench' && <Benchmarks />}
      {tab === 'history' && <ChangesHistory />}
    </div>
  );
}
