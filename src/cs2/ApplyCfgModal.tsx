import { useEffect, useState } from 'react';
import { CheckCircle2, FileCode2 } from 'lucide-react';
import { api } from '@/services/api';
import { Alert, Button, Modal, useAction } from '@/ui';
import type { ApplyResult, Cs2Status } from '@/types/models';

/**
 * Confirmação obrigatória antes de qualquer gravação no CS2: mostra o conteúdo exato,
 * onde será gravado e como desfazer. Nunca sobrescreve o config do usuário (usa cs2companion.cfg).
 */
export function ApplyCfgModal({ title, body, onClose }: { title: string; body: string; onClose: () => void }) {
  const [status, setStatus] = useState<Cs2Status | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ApplyResult | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  const { busy, run } = useAction();

  useEffect(() => {
    api.cs2Status().then(setStatus).catch(() => {});
    api.cs2Running().then(setRunning).catch(() => {});
    api.cs2ValidateCfg(body).then(() => setInvalid(null), (e: Error) => setInvalid(e.message));
  }, [body]);

  const apply = () => run('apply', () => api.cs2ApplyCfg(title, body)).then((r) => r && setResult(r));
  const autoexec = () => run('autoexec', () => api.cs2AddAutoexec(), 'autoexec.cfg atualizado (com backup)').then((r) => r && setResult((x) => x && { ...x, autoexecHasCompanion: true }));

  if (result) {
    return (
      <Modal title="Configuração gravada" onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Concluir</Button>}>
        <Alert tone="success" title="cs2companion.cfg gravado">
          <span className="mono small" style={{ overflowWrap: 'anywhere' }}>{result.path}</span>
        </Alert>
        <div className="stack tight">
          <div className="strong">Como usar no jogo</div>
          <p className="muted">Abra o console do CS2 (tecla <span className="kbd">'</span> ou <span className="kbd">~</span>) e digite <span className="kbd">exec cs2companion</span>.</p>
          {result.cs2Running && <p className="muted">O CS2 está aberto: a mudança só vale depois do comando acima.</p>}
        </div>
        {!result.autoexecHasCompanion && (
          <Alert tone="info" title="Aplicar sempre ao abrir o jogo (opcional)">
            <div className="row" style={{ marginTop: 6 }}>
              <span>Acrescenta <span className="mono">exec cs2companion</span> ao seu autoexec.cfg, com backup.</span>
              <Button size="sm" loading={busy === 'autoexec'} onClick={autoexec}>Adicionar ao autoexec</Button>
            </div>
          </Alert>
        )}
        <p className="small muted">Para desfazer: Desempenho → Histórico de alterações → Desfazer. O arquivo anterior foi guardado.</p>
      </Modal>
    );
  }

  const noInstall = status && !status.install;
  return (
    <Modal
      title={<span className="row"><FileCode2 size={17} /> Aplicar ao CS2: {title}</span>}
      onClose={onClose}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" icon={<CheckCircle2 size={15} />} disabled={!!noInstall || !!invalid} loading={busy === 'apply'} onClick={apply}>Confirmar e gravar</Button></>}
    >
      <p className="muted">
        O app grava apenas o arquivo <span className="mono">cs2companion.cfg</span> na pasta de configs do CS2. Seu config pessoal não é tocado,
        e o conteúdo anterior fica guardado para desfazer.
      </p>
      {noInstall && <Alert tone="danger" title="CS2 não encontrado">Instale o Counter-Strike 2 pela Steam para aplicar configurações.</Alert>}
      {status?.install && <div className="small muted mono" style={{ overflowWrap: 'anywhere' }}>{status.install.cfgDir}</div>}
      {running && <Alert tone="warning">O CS2 está aberto. Depois de gravar, rode <span className="mono">exec cs2companion</span> no console.</Alert>}
      {invalid && <Alert tone="danger" title="Conteúdo recusado pela validação">{invalid}</Alert>}
      <div>
        <div className="small strong" style={{ marginBottom: 6 }}>Conteúdo exato que será gravado</div>
        <pre className="code-block">{body || '// (vazio)'}</pre>
      </div>
    </Modal>
  );
}
