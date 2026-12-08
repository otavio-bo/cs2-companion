import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Info, Loader2, Search, X, XCircle } from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Badge } from '@/components/Badge';
import { reliabilityLabel, reliabilityTone } from '@/datasync/reliability';
import type { Reliability } from '@/types/datasync';
import { NotInTauriError } from '@/services/api';
import { formatDateTime, timeAgo } from '@/utils/format';
import type { AsyncState } from '@/hooks/useAsync';

// ───────────── Básicos ─────────────

export function PageHeader({ eyebrow, title, desc, actions }: { eyebrow?: string; title: string; desc?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {desc && <p className="desc">{desc}</p>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export function Card({ title, sub, icon, right, children, className = '', flush }: {
  title?: ReactNode; sub?: ReactNode; icon?: ReactNode; right?: ReactNode; children?: ReactNode; className?: string; flush?: boolean;
}) {
  return (
    <section className={`card ${flush ? 'flush' : ''} ${className}`}>
      {(title || right) && (
        <div className="card-head" style={flush ? { padding: '14px 16px 0' } : undefined}>
          {icon}
          <div>
            {title && <h3>{title}</h3>}
            {sub && <div className="sub">{sub}</div>}
          </div>
          {right && <div className="right">{right}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint, sm, suffix }: { label: string; value: ReactNode; hint?: ReactNode; sm?: boolean; suffix?: string }) {
  const empty = value === null || value === undefined || value === '';
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className={`stat-value ${sm ? 'sm' : ''} ${empty ? 'na' : ''}`}>{empty ? '—' : <>{value}{suffix}</>}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'default'; size?: 'sm'; icon?: ReactNode; loading?: boolean; iconOnly?: boolean };
export function Button({ variant = 'default', size, icon, loading, iconOnly, children, className = '', disabled, ...rest }: BtnProps) {
  return (
    <button
      className={`btn ${variant !== 'default' ? variant : ''} ${size ?? ''} ${iconOnly ? 'icon' : ''} ${className}`}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <Loader2 size={15} className="spin" /> : icon}
      {children}
    </button>
  );
}

export function Toggle({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`toggle ${on ? 'on' : ''}`} disabled={disabled} onClick={() => onChange(!on)} />;
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="search">
      <Search size={15} />
      <input className="input" value={value} placeholder={placeholder ?? 'Buscar…'} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className={`tab ${value === t.id ? 'active' : ''}`} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.id} className={value === o.id ? 'active' : ''} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Alert({ tone = 'info', children, title }: { tone?: 'info' | 'warning' | 'danger' | 'success'; children: ReactNode; title?: string }) {
  const Icon = tone === 'danger' ? XCircle : tone === 'warning' ? AlertTriangle : tone === 'success' ? CheckCircle2 : Info;
  return (
    <div className={`alert ${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon size={16} />
      <div>{title && <div className="strong">{title}</div>}{children}</div>
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <h4>{title}</h4>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Skeleton({ h = 16, w = '100%' }: { h?: number; w?: number | string }) {
  return <div className="skeleton" style={{ height: h, width: w }} />;
}

export function ErrorState({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  if (error instanceof NotInTauriError) {
    return <Alert tone="warning" title="Abra o CS2 Companion pelo aplicativo">Esta tela lê dados do computador e só funciona no app desktop instalado.</Alert>;
  }
  return (
    <Alert tone="danger" title="Não foi possível carregar">
      <div className="row" style={{ marginTop: 4 }}>
        <span>{error.message}</span>
        {onRetry && <Button size="sm" onClick={onRetry}>Tentar de novo</Button>}
      </div>
    </Alert>
  );
}

/** Renderiza estados de carregamento/erro e entrega os dados prontos. */
export function Async<T>({ state, reload, children, skeleton }: { state: AsyncState<T>; reload?: () => void; children: (data: T) => ReactNode; skeleton?: ReactNode }) {
  if (state.status === 'loading') return <>{skeleton ?? <div className="stack"><Skeleton h={18} w="40%" /><Skeleton h={14} /><Skeleton h={14} w="80%" /></div>}</>;
  if (state.status === 'error') return <ErrorState error={state.error} onRetry={reload} />;
  return <>{children(state.data)}</>;
}

// ───────────── Proveniência ─────────────

export function ReliabilityBadge({ value }: { value: Reliability | null | undefined }) {
  if (!value) return null;
  return <Badge tone={reliabilityTone[value]}>{reliabilityLabel[value]}</Badge>;
}

/** Linha de origem: "Fonte · verificado há X · link". Obrigatória em todo dado externo. */
export function SourceLine({ name, url, verifiedAt, reliability }: { name?: string | null; url?: string | null; verifiedAt?: string | null; reliability?: Reliability | null }) {
  return (
    <div className="row small muted">
      <ReliabilityBadge value={reliability} />
      <span>{name ?? (reliability === 'user' ? 'Informado por você' : reliability === 'demo' ? 'Dado fictício de demonstração' : 'Sem fonte')}</span>
      {verifiedAt && <span title={formatDateTime(verifiedAt)}>· verificado {timeAgo(verifiedAt)}</span>}
      {url && <ExtLink href={url}>ver fonte</ExtLink>}
    </div>
  );
}

export function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <button className="link-btn row" style={{ display: 'inline-flex', gap: 4 }} onClick={() => openUrl(href).catch(() => window.open(href, '_blank'))}>
      {children}<ExternalLink size={12} />
    </button>
  );
}

// ───────────── Modal ─────────────

export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h3>{title}</h3>
          <Button variant="ghost" iconOnly size="sm" aria-label="Fechar" style={{ marginLeft: 'auto' }} onClick={onClose} icon={<X size={16} />} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ title, onClose, children, actions }: { title: ReactNode; onClose: () => void; children: ReactNode; actions?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <>
      <div className="backdrop" style={{ background: 'rgb(3 4 8 / 0.45)', zIndex: 39 }} onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true">
        <div className="modal-head">
          <h3 style={{ minWidth: 0 }}>{title}</h3>
          <div className="row" style={{ marginLeft: 'auto' }}>
            {actions}
            <Button variant="ghost" iconOnly size="sm" aria-label="Fechar" onClick={onClose} icon={<X size={16} />} />
          </div>
        </div>
        <div className="drawer-body">{children}</div>
      </aside>
    </>
  );
}

// ───────────── Toasts e confirmação ─────────────

type ToastTone = 'success' | 'error' | 'info' | 'warning';
interface ToastItem { id: number; tone: ToastTone; title: string; body?: string; }
interface ConfirmOpts { title: string; body: ReactNode; confirmLabel?: string; danger?: boolean; }
interface Ctx { toast: (tone: ToastTone, title: string, body?: string) => void; confirm: (o: ConfirmOpts) => Promise<boolean>; }
const UiCtx = createContext<Ctx | null>(null);

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pending, setPending] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const seq = useRef(0);
  const toast = useCallback((tone: ToastTone, title: string, body?: string) => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-3), { id, tone, title, body }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 8000 : 4500);
  }, []);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setPending({ ...o, resolve })), []);
  const close = (v: boolean) => { pending?.resolve(v); setPending(null); };
  return (
    <UiCtx.Provider value={{ toast, confirm }}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            <div style={{ minWidth: 0 }}>
              <div className="t-title">{t.title}</div>
              {t.body && <div className="muted small" style={{ overflowWrap: 'anywhere' }}>{t.body}</div>}
            </div>
            <button className="btn ghost icon sm" style={{ marginLeft: 'auto' }} aria-label="Fechar" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}><X size={14} /></button>
          </div>
        ))}
      </div>
      {pending && (
        <Modal
          title={pending.title}
          onClose={() => close(false)}
          footer={<><Button onClick={() => close(false)}>Cancelar</Button><Button variant={pending.danger ? 'danger' : 'primary'} onClick={() => close(true)}>{pending.confirmLabel ?? 'Confirmar'}</Button></>}
        >
          {pending.body}
        </Modal>
      )}
    </UiCtx.Provider>
  );
}

export function useUi(): Ctx {
  const c = useContext(UiCtx);
  if (!c) throw new Error('UiProvider ausente');
  return c;
}

/** Executa uma ação com toast de sucesso/erro e estado de carregamento. */
export function useAction() {
  const { toast } = useUi();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(async <T,>(key: string, fn: () => Promise<T>, success?: string | ((r: T) => string)): Promise<T | undefined> => {
    setBusy(key);
    try {
      const r = await fn();
      if (success) toast('success', typeof success === 'function' ? success(r) : success);
      return r;
    } catch (e) {
      toast('error', 'Algo deu errado', e instanceof Error ? e.message : String(e));
      return undefined;
    } finally {
      setBusy(null);
    }
  }, [toast]);
  return { busy, run };
}
