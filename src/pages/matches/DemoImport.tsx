// Importação de demos (.dem): lista a pasta de replays do CS2, analisa no próprio app (WASM) e grava a partida.
import { useRef, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { CheckCircle2, FileUp, FolderOpen, Loader2 } from 'lucide-react';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Alert, Async, Button, Empty, Modal, useUi } from '@/ui';
import { formatDateTime } from '@/utils/format';
import { analyzeDemo, sha256Hex } from '@/demo/run';
import type { MatchAnalysis, PlayerStats } from '@/demo/analyze.ts';

type Status = { kind: 'reading' | 'analyzing' | 'saving' } | { kind: 'done'; duplicate: boolean } | { kind: 'error'; message: string };
interface Pick { analysis: MatchAnalysis; resolve: (r: { me: string; remember: boolean } | null) => void; }

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(0)} MB`;
const LABEL = { reading: 'Lendo…', analyzing: 'Analisando…', saving: 'Salvando…' } as const;

/** Pergunta qual dos 10 jogadores é o usuário (quando o perfil e as contas Steam não resolvem). */
function WhoAmI({ pick, canRemember, onDone }: { pick: Pick; canRemember: boolean; onDone: () => void }) {
  const [remember, setRemember] = useState(true);
  const answer = (r: { me: string; remember: boolean } | null) => { pick.resolve(r); onDone(); };
  const team = (t: 'A' | 'B') => pick.analysis.players.filter((p) => p.team === t);
  const col = (ps: PlayerStats[]) => (
    <div className="stack tight">{ps.map((p) => (
      <Button key={p.steamid} onClick={() => answer({ me: p.steamid, remember: canRemember && remember })}>{p.name}</Button>
    ))}</div>
  );
  return (
    <Modal title="Qual destes é você?" onClose={() => answer(null)} footer={<Button onClick={() => answer(null)}>Pular esta demo</Button>}>
      <p className="small muted">Não achamos sua conta Steam nesta partida. Escolha seu nome para o app saber quais números são seus.</p>
      <div className="grid g2">{col(team('A'))}{col(team('B'))}</div>
      {canRemember && <label className="check small"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Salvar esta conta Steam no meu perfil</label>}
    </Modal>
  );
}

export function DemoImportModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const folder = useAsync(() => api.demoList(), []);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [running, setRunning] = useState(false);
  const [pick, setPick] = useState<Pick | null>(null);
  const [canRemember, setCanRemember] = useState(false);
  const meCache = useRef<string | null>(null);
  const { toast } = useUi();

  const set = (path: string, s: Status) => setStatus((x) => ({ ...x, [path]: s }));

  /** Conta do usuário: perfil, contas Steam deste PC ou escolha manual (lembrada durante a importação). */
  const whoAmI = async (a: MatchAnalysis): Promise<{ me: string; remember: boolean } | null> => {
    const ids = new Set(a.players.map((p) => p.steamid));
    if (meCache.current && ids.has(meCache.current)) return { me: meCache.current, remember: false };
    const [profile, cs2] = await Promise.all([api.profile().catch(() => null), api.cs2Status().catch(() => null)]);
    const known = [profile?.steamId64, ...(cs2?.accounts ?? []).map((x) => x.steamId64)].find((id) => id && ids.has(id));
    if (known) return { me: known, remember: !profile?.steamId64 };
    setCanRemember(!profile?.steamId64);
    const r = await new Promise<{ me: string; remember: boolean } | null>((resolve) => setPick({ analysis: a, resolve }));
    if (r) meCache.current = r.me;
    return r;
  };

  const importOne = async (path: string): Promise<boolean> => {
    try {
      set(path, { kind: 'reading' });
      const buf = await api.demoRead(path);
      const sha256 = await sha256Hex(buf);
      set(path, { kind: 'analyzing' });
      const analysis = await analyzeDemo(buf);
      const who = await whoAmI(analysis);
      if (!who) { set(path, { kind: 'error', message: 'Pulada: jogador não escolhido.' }); return false; }
      set(path, { kind: 'saving' });
      const r = await api.demoImport({ sha256, me: who.me, path, rememberMe: who.remember, analysis });
      set(path, { kind: 'done', duplicate: r.duplicate });
      return !r.duplicate;
    } catch (e) {
      set(path, { kind: 'error', message: e instanceof Error ? e.message : String(e) });
      return false;
    }
  };

  const importMany = async (paths: string[]) => {
    setRunning(true);
    let added = 0;
    for (const p of paths) if (await importOne(p)) added++;
    setRunning(false);
    if (added) { toast('success', added === 1 ? '1 partida importada' : `${added} partidas importadas`); onImported(); }
    folder.reload();
  };

  const chooseFile = async () => {
    const r = await open({ multiple: true, filters: [{ name: 'Demo do CS2', extensions: ['dem'] }] });
    const paths = Array.isArray(r) ? r : r ? [r] : [];
    if (paths.length) await importMany(paths);
  };

  const badge = (path: string, imported: boolean) => {
    const s = status[path];
    if (!s) return imported ? <span className="row nowrap small muted"><CheckCircle2 size={14} /> importada</span> : null;
    if (s.kind === 'done') return <span className="row nowrap small"><CheckCircle2 size={14} /> {s.duplicate ? 'já estava salva' : 'importada'}</span>;
    if (s.kind === 'error') return <span className="small" style={{ color: 'var(--danger, #ff5252)' }}>{s.message}</span>;
    return <span className="row nowrap small muted"><Loader2 size={14} className="spin" /> {LABEL[s.kind]}</span>;
  };

  return (
    <Modal wide title="Importar demos" onClose={() => !running && onClose()}
      footer={<><Button icon={<FileUp size={15} />} disabled={running} onClick={chooseFile}>Escolher arquivo…</Button><Button disabled={running} onClick={onClose}>Fechar</Button></>}>
      <p className="small muted">A demo é lida aqui no computador, pelo mesmo leitor do site. Só as estatísticas ficam salvas; o arquivo não sai do PC.</p>
      <Async state={folder.state} reload={folder.reload}>
        {(f) => {
          const fresh = f.files.filter((x) => !x.imported && status[x.path]?.kind !== 'done');
          return !f.dir ? (
            <Alert tone="warning">CS2 não encontrado neste computador. Use “Escolher arquivo…” para importar uma demo baixada.</Alert>
          ) : f.files.length === 0 ? (
            <Empty icon={<FolderOpen size={22} />} title="Nenhuma demo na pasta do CS2">No CS2: Assistir → Suas partidas → baixar. As demos aparecem aqui.</Empty>
          ) : (
            <div className="stack">
              <div className="row">
                <span className="small muted" style={{ overflowWrap: 'anywhere' }}>{f.dir}</span>
                <Button variant="primary" style={{ marginLeft: 'auto' }} disabled={running || fresh.length === 0} loading={running}
                  onClick={() => importMany(fresh.map((x) => x.path))}>{fresh.length ? `Importar ${fresh.length} nova(s)` : 'Tudo importado'}</Button>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Arquivo</th><th>Data</th><th className="num">Tamanho</th><th /></tr></thead>
                  <tbody>{f.files.map((x) => (
                    <tr key={x.path}>
                      <td className="strong">{x.name}</td>
                      <td className="small muted">{x.modifiedAt ? formatDateTime(x.modifiedAt) : '—'}</td>
                      <td className="num small muted">{mb(x.size)}</td>
                      <td>{badge(x.path, x.imported) ?? <Button size="sm" disabled={running} onClick={() => importMany([x.path])}>Importar</Button>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          );
        }}
      </Async>
      {Object.entries(status).filter(([p]) => !(folder.state.status === 'ok' && folder.state.data.files.some((x) => x.path === p))).map(([p]) => (
        <div key={p} className="row small"><span className="muted" style={{ overflowWrap: 'anywhere' }}>{p}</span><span style={{ marginLeft: 'auto' }}>{badge(p, false)}</span></div>
      ))}
      {pick && <WhoAmI pick={pick} canRemember={canRemember} onDone={() => setPick(null)} />}
    </Modal>
  );
}
