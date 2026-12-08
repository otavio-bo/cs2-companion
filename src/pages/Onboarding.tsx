import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronRight, Plug, RefreshCw, User, XCircle } from 'lucide-react';
import { useApp } from '@/app/AppContext';
import { api } from '@/services/api';
import { Alert, Button, Field, useAction } from '@/ui';
import type { Cs2Status } from '@/types/models';

const STEPS = ['Boas-vindas', 'Seu jogo', 'Perfil', 'Dados'];

export default function Onboarding() {
  const { reloadProfile } = useApp();
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<Cs2Status | null>(null);
  const [nick, setNick] = useState('');
  const [steamId, setSteamId] = useState('');
  const [gsi, setGsi] = useState(false);
  const [vrs, setVrs] = useState(true);
  const [github, setGithub] = useState(true);
  const { busy, run } = useAction();

  useEffect(() => {
    api.cs2Status().then((s) => {
      setStatus(s);
      const acc = s.accounts[0];
      if (acc) { setNick(acc.personaName); setSteamId(acc.steamId64); }
      setGsi(!!s.install && !s.gsiInstalled);
    }).catch(() => setStatus(null));
  }, []);

  const finish = () => run('finish', async () => {
    await api.profileUpdate({ nickname: nick || null, steamId64: steamId || null, faceitNickname: '' });
    if (gsi && status?.install && !status.gsiInstalled) await api.cs2InstallGsi();
    if (vrs) await api.sourceUpdate('valve_vrs', true);
    if (github) await api.sourceUpdate('github', true);
    await api.gamesScan().catch(() => 0);
    await api.onboardingComplete();
  }).then(reloadProfile);

  const Check = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => (
    <div className="row nowrap">{ok ? <CheckCircle2 size={17} color="#00e676" /> : <XCircle size={17} color="#ff5252" />}<span>{children}</span></div>
  );

  return (
    <div className="onboard">
      <div className="card pad-lg onboard-card stack" style={{ gap: 20 }}>
        <div className="steps">{STEPS.map((s, i) => <span key={s} className={i <= step ? 'done' : ''} title={s} />)}</div>
        {step === 0 && (
          <>
            <div className="brand" style={{ padding: 0 }}>
              <div className="brand-mark" style={{ width: 44, height: 44 }}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round"><circle cx="12" cy="12" r="6.5" /><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5" /></svg></div>
              <div><h1 style={{ fontSize: 28 }}>CS2 Companion</h1><div className="muted">Configs, miras, partidas e desempenho num lugar só.</div></div>
            </div>
            <div className="grid g2">
              {[
                ['Dados com origem', 'Cada informação mostra a fonte e quando foi verificada. Nada é inventado.'],
                ['Nada muda sem você', 'Toda alteração no jogo ou no Windows é explicada, confirmada e reversível.'],
                ['Partidas reais', 'K/D, ADR e HS% vêm das suas partidas, via integração oficial da Valve.'],
                ['Privado', 'Tudo fica no seu computador. Chaves de API ficam no Cofre do Windows.'],
              ].map(([t, d]) => <div key={t} className="card" style={{ background: 'var(--bg)' }}><div className="strong">{t}</div><div className="small muted">{d}</div></div>)}
            </div>
          </>
        )}
        {step === 1 && (
          <>
            <h2>Seu Counter-Strike 2</h2>
            {!status ? <p className="muted">Procurando…</p> : (
              <div className="stack">
                <Check ok={status.steamFound}>Steam {status.steamFound ? 'encontrada' : 'não encontrada'}</Check>
                <Check ok={!!status.install}>CS2 {status.install ? 'instalado' : 'não encontrado nas bibliotecas da Steam'}</Check>
                <Check ok={status.accounts.length > 0}>{status.accounts.length} conta(s) Steam neste computador</Check>
                {status.install && (
                  <div className="card" style={{ background: 'var(--bg)' }}>
                    <label className="check" style={{ alignItems: 'flex-start' }}>
                      <input type="checkbox" checked={gsi || status.gsiInstalled} disabled={status.gsiInstalled} onChange={(e) => setGsi(e.target.checked)} style={{ marginTop: 3 }} />
                      <span><span className="strong" style={{ color: 'var(--text)' }}><Plug size={14} style={{ verticalAlign: -2 }} /> Registrar minhas partidas automaticamente (GSI)</span><br />
                        Instala um arquivo de integração oficial na pasta de configs do CS2 (com backup). {status.gsiInstalled && <b>Já instalado.</b>}</span>
                    </label>
                  </div>
                )}
              </div>
            )}
          </>
        )}
        {step === 2 && (
          <>
            <h2><User size={20} style={{ verticalAlign: -3 }} /> Seu perfil</h2>
            <Field label="Apelido"><input className="input" value={nick} maxLength={40} onChange={(e) => setNick(e.target.value)} /></Field>
            <Field label="SteamID64 (opcional)" hint={status?.accounts.length ? 'Detectada da Steam deste computador.' : 'Encontre em steamid.io ou no seu perfil Steam.'}>
              <input className="input mono" value={steamId} onChange={(e) => setSteamId(e.target.value.trim())} />
            </Field>
          </>
        )}
        {step === 3 && (
          <>
            <h2><RefreshCw size={20} style={{ verticalAlign: -3 }} /> Fontes de dados</h2>
            <p className="muted">Escolha o que sincronizar. Dá para mudar depois na Central Data Sync.</p>
            <label className="check"><input type="checkbox" checked={vrs} onChange={(e) => setVrs(e.target.checked)} /> Ranking oficial da Valve (equipes e elencos, semanal)</label>
            <label className="check"><input type="checkbox" checked={github} onChange={(e) => setGithub(e.target.checked)} /> Projetos da comunidade no GitHub (ferramentas e recursos)</label>
            <Alert tone="info">Steam e FACEIT exigem uma chave de API sua; configure em Data Sync → Chaves de API quando quiser.</Alert>
          </>
        )}
        <div className="row between">
          <Button variant="ghost" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>Voltar</Button>
          {step < STEPS.length - 1
            ? <Button variant="primary" icon={<ChevronRight size={15} />} onClick={() => setStep((s) => s + 1)}>Continuar</Button>
            : <Button variant="primary" loading={busy === 'finish'} onClick={finish}>Começar a usar</Button>}
        </div>
      </div>
    </div>
  );
}
