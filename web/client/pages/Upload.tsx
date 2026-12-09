import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileUp, Loader2 } from 'lucide-react';
import { Alert, PageHeader } from '@/ui';
import { api, MODE } from '../api';
import { SteamButton, useSession } from '../session';

type Phase = { kind: 'idle' } | { kind: 'uploading'; pct: number; name: string } | { kind: 'error'; message: string };

export function UploadPage() {
  const { user, loaded } = useSession();
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const send = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.dem$/i.test(file.name)) { setPhase({ kind: 'error', message: 'Escolha um arquivo .dem do CS2.' }); return; }
    setPhase({ kind: 'uploading', pct: 0, name: file.name });
    try {
      const r = await api.upload(file, (pct) => setPhase({ kind: 'uploading', pct, name: file.name }));
      navigate(`/partida/${r.id}${r.duplicate ? '?ja=1' : ''}`);
    } catch (e) {
      setPhase({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <div className="page" style={{ maxWidth: 820 }}>
      <PageHeader eyebrow="Análise" title={MODE === 'local' ? 'Analisar demo' : 'Enviar demo'} desc="Escolha o arquivo .dem de uma partida de CS2 (Premier, Competitivo, FACEIT ou servidor próprio). Partidas de qualquer um dos 10 jogadores podem ser enviadas." />
      {MODE === 'server' && !loaded ? null : MODE === 'server' && !user ? (
        <div className="card pad-lg stack" style={{ alignItems: 'flex-start' }}>
          <h3>Entre para enviar</h3>
          <p className="muted">O login usa a página oficial da Steam: o site recebe só o seu SteamID público, nunca a sua senha. Isso evita abuso e liga as partidas ao seu perfil.</p>
          <SteamButton />
        </div>
      ) : (
        <>
          <div
            className={`dropzone ${over ? 'over' : ''}`}
            role="button" tabIndex={0}
            onClick={() => phase.kind !== 'uploading' && input.current?.click()}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); if (phase.kind !== 'uploading') void send(e.dataTransfer.files[0]); }}
          >
            {phase.kind === 'uploading' ? (
              <>
                <Loader2 size={32} className="spin" style={{ color: 'var(--primary)' }} />
                <div className="strong">{phase.pct < 100 ? `${MODE === 'local' ? 'Lendo' : 'Enviando'} ${phase.name}… ${phase.pct}%` : 'Analisando a demo… (alguns segundos)'}</div>
                <div className="progress" style={{ width: 320, maxWidth: '100%' }}><div style={{ width: `${phase.pct}%` }} /></div>
              </>
            ) : (
              <>
                <FileUp size={32} style={{ color: 'var(--primary)' }} />
                <div className="strong">Arraste o arquivo .dem aqui ou clique para escolher</div>
                <div className="small muted">{MODE === 'local' ? 'A demo é lida aqui no seu navegador e não é enviada a lugar nenhum.' : 'Até 600 MB. Uma partida Premier costuma ter entre 80 e 300 MB.'}</div>
              </>
            )}
            <input ref={input} type="file" accept=".dem" hidden onChange={(e) => void send(e.target.files?.[0])} />
          </div>
          {phase.kind === 'error' && <Alert tone="danger" title="Não foi possível analisar">{phase.message}</Alert>}
          <div className="card stack small">
            <div className="strong">Onde achar a demo</div>
            <ul className="stack tight muted" style={{ margin: 0, paddingLeft: 18 }}>
              <li><strong>Premier/Competitivo:</strong> no CS2, Assistir → Suas partidas → baixar a partida. O arquivo vai para <code>Steam\steamapps\common\Counter-Strike Global Offensive\game\csgo\replays</code>.</li>
              <li><strong>FACEIT:</strong> na sala da partida, “Assistir demo” baixa um .dem compactado (.gz ou .zst): descompacte antes de enviar.</li>
              <li>A data da partida vem da data do arquivo. Se o arquivo foi copiado depois, a data pode ficar diferente.</li>
            </ul>
            <div className="muted tiny">{MODE === 'local' ? 'Só as estatísticas ficam salvas, e só neste navegador. A demo não sai do seu computador.' : 'A demo é apagada logo depois da análise. Ficam guardadas só as estatísticas da partida.'}</div>
          </div>
        </>
      )}
    </div>
  );
}
