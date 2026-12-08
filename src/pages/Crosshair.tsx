import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Copy, Download, FileInput, RotateCcw, Save, Star, Trash2, Wand2 } from 'lucide-react';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Async, Button, Card, Empty, Field, PageHeader, ReliabilityBadge, Segmented, SourceLine, Tabs, Toggle, useAction, useUi } from '@/ui';
import { ApplyCfgModal } from '@/cs2/ApplyCfgModal';
import { buildCfg } from '@/cs2/cfg';
import { DEFAULT_XHAIR, drawCrosshair, fromConvars, fromShareCode, PRESET_COLORS, rgbOf, STYLE_LABELS, toConvars, toShareCode, type Xhair } from '@/cs2/crosshair';

type Bg = 'dust' | 'dark' | 'sky' | 'white';

function paintBackground(ctx: CanvasRenderingContext2D, w: number, h: number, bg: Bg) {
  if (bg === 'white') { ctx.fillStyle = '#f2f2f2'; ctx.fillRect(0, 0, w, h); return; }
  if (bg === 'dark') { ctx.fillStyle = '#15161b'; ctx.fillRect(0, 0, w, h); return; }
  if (bg === 'sky') {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#8fb7d9'); g.addColorStop(0.62, '#d9e6ee'); g.addColorStop(0.62, '#a08a6a'); g.addColorStop(1, '#7c6648');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); return;
  }
  // "parede de areia": blocos em tons quentes (genérico, não é imagem do jogo)
  ctx.fillStyle = '#c9a874'; ctx.fillRect(0, 0, w, h);
  const bh = h / 9;
  for (let row = 0; row < 10; row++) {
    const off = (row % 2) * (bh * 1.1);
    for (let x = -bh * 2; x < w; x += bh * 2.2) {
      const shade = 190 + ((row * 31 + Math.round(x)) % 23);
      ctx.fillStyle = `rgb(${shade + 20},${shade - 10},${shade - 70})`;
      ctx.fillRect(x + off + 2, row * bh + 2, bh * 2.2 - 4, bh - 4);
    }
  }
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, h * 0.5, w, 2);
}

function Preview({ x, bg, zoom }: { x: Xhair; bg: Bg; zoom: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth * dpr; const h = c.clientHeight * dpr;
    c.width = w; c.height = h;
    const ctx = c.getContext('2d'); if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    paintBackground(ctx, w, h, bg);
    drawCrosshair(ctx, x, Math.round(w / 2), Math.round(h / 2), zoom * dpr * (h / 1080) * 2);
  }, [x, bg, zoom]);
  return <div className="xhair-stage"><canvas ref={ref} aria-label="Prévia da mira" /></div>;
}

function Slider({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <Field label={`${label}: ${value}`}>
      <div className="row nowrap">
        <input className="range" type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
        <input className="input" style={{ width: 76 }} type="number" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      </div>
    </Field>
  );
}

export default function CrosshairPage() {
  const [params] = useSearchParams();
  const [x, setX] = useState<Xhair>(DEFAULT_XHAIR);
  const [bg, setBg] = useState<Bg>('dust');
  const [zoom, setZoom] = useState<'1' | '2' | '4'>('2');
  const [code, setCode] = useState('');
  const [codeErr, setCodeErr] = useState<string | null>(null);
  const [name, setName] = useState('Minha mira');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [tab, setTab] = useState<'mine' | 'pros'>('mine');
  const [apply, setApply] = useState(false);
  const { toast, confirm } = useUi();
  const { busy, run } = useAction();
  const lib = useAsync(() => api.crosshairs(), []);
  const pros = useAsync(() => api.crosshairsProCodes(), []);
  const set = <K extends keyof Xhair>(k: K, v: Xhair[K]) => setX((p) => ({ ...p, [k]: v }));

  const importCode = (c: string, label?: string) => {
    try { setX(fromShareCode(c)); setCodeErr(null); setCode(c.trim()); if (label) setName(label); setEditingId(null); }
    catch (e) { setCodeErr((e as Error).message); }
  };
  useEffect(() => { const c = params.get('code'); if (c) importCode(c, 'Mira importada'); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  let shareCode = '';
  try { shareCode = toShareCode(x); } catch { shareCode = ''; }
  const convars = toConvars(x);
  const cfg = buildCfg({ crosshair: convars });
  const [cr, cg, cb] = rgbOf(x);

  const loadFromGame = () => run('game', async () => {
    const c = await api.cs2ReadConfig();
    if (!Object.keys(c.crosshair).length) throw new Error('Nenhuma configuração de mira encontrada nos arquivos do CS2.');
    setX(fromConvars(c.crosshair)); setName('Mira atual do jogo'); setEditingId(null);
  }, 'Mira atual do CS2 carregada');
  const saveLib = () => run('save', () => api.crosshairSave({ id: editingId ?? undefined, name, shareCode: shareCode || null, params: { ...x } }), 'Mira salva na biblioteca').then((id) => { if (id) { setEditingId(id); lib.reload(); } });
  const del = async (id: number, n: string) => {
    if (await confirm({ title: 'Excluir mira', body: <p>Excluir “{n}” da biblioteca?</p>, confirmLabel: 'Excluir', danger: true })) {
      await run('del', () => api.crosshairDelete(id), 'Mira excluída'); lib.reload(); if (editingId === id) setEditingId(null);
    }
  };
  const copy = async (t: string, what: string) => { await navigator.clipboard.writeText(t); toast('success', `${what} copiado`); };

  return (
    <div className="page">
      <PageHeader eyebrow="Miras" title="Gerador de mira"
        desc="Edite com prévia ao vivo, importe códigos do jogo ou de profissionais e aplique ao CS2 com confirmação."
        actions={<>
          <Button icon={<Download size={15} />} loading={busy === 'game'} onClick={loadFromGame}>Carregar mira do jogo</Button>
          <Button icon={<RotateCcw size={15} />} onClick={() => { setX(DEFAULT_XHAIR); setEditingId(null); setName('Minha mira'); }}>Padrão</Button>
        </>} />
      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1.35fr) minmax(320px, 1fr)' }}>
        <div className="stack">
          <Card>
            <Preview x={x} bg={bg} zoom={Number(zoom)} />
            <div className="row between" style={{ marginTop: 12 }}>
              <Segmented value={bg} onChange={setBg} options={[{ id: 'dust', label: 'Parede' }, { id: 'sky', label: 'Céu' }, { id: 'dark', label: 'Escuro' }, { id: 'white', label: 'Claro' }]} />
              <Segmented value={zoom} onChange={setZoom} options={[{ id: '1', label: '1×' }, { id: '2', label: '2×' }, { id: '4', label: '4×' }]} />
            </div>
            <p className="tiny muted" style={{ marginTop: 8 }}>Prévia aproximada em 1080p. O tamanho exato depende da resolução e do estilo; confirme no jogo.</p>
          </Card>
          <Card title="Código de compartilhamento" icon={<FileInput size={16} />}>
            <div className="stack">
              <div className="row nowrap">
                <input className={`input mono ${codeErr ? 'error' : ''}`} placeholder="Cole um código CSGO-xxxxx-… ou do CS2" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && importCode(code)} />
                <Button onClick={() => importCode(code)} disabled={!code.trim()}>Importar</Button>
              </div>
              {codeErr && <span className="small neg">{codeErr}</span>}
              <div className="row nowrap">
                <code className="code-block" style={{ flex: 1, padding: '8px 10px' }}>{shareCode || 'Valores fora do intervalo do código'}</code>
                <Button icon={<Copy size={14} />} disabled={!shareCode} onClick={() => copy(shareCode, 'Código')}>Copiar</Button>
              </div>
              <p className="tiny muted">No CS2: Configurações → Jogo → Mira → “Compartilhar ou importar”.</p>
            </div>
          </Card>
          <Card title="Biblioteca" right={<Tabs value={tab} onChange={setTab} tabs={[{ id: 'mine', label: 'Minhas' }, { id: 'pros', label: 'De profissionais' }]} />}>
            {tab === 'mine' ? (
              <Async state={lib.state} reload={lib.reload}>
                {(rows) => rows.length === 0 ? <Empty title="Nenhuma mira salva">Ajuste a mira e clique em “Salvar na biblioteca”.</Empty> : (
                  <div className="list">
                    {rows.map((r) => (
                      <div key={r.id} className="list-item">
                        <span className="swatch" style={{ background: `rgb(${rgbOf(fromConvars(toConvars({ ...DEFAULT_XHAIR, ...(r.params as Partial<Xhair>) }))).join(',')})` }} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="strong ellipsis">{r.name} {r.favorite ? <Star size={12} fill="#ff5722" color="#ff5722" /> : null}</div>
                          <div className="tiny muted mono ellipsis">{r.shareCode ?? 'sem código'}</div>
                        </div>
                        <ReliabilityBadge value={r.effectiveReliability} />
                        <Button size="sm" onClick={() => { setX({ ...DEFAULT_XHAIR, ...(r.params as Partial<Xhair>) }); setName(r.name); setEditingId(r.origin === 'user' || r.origin === 'imported' ? r.id : null); }}>Editar</Button>
                        <Button size="sm" iconOnly variant="ghost" aria-label="Favoritar" icon={<Star size={14} />} onClick={async () => { await api.toggleFavorite('crosshair', r.id); lib.reload(); }} />
                        {(r.origin === 'user' || r.origin === 'imported') && <Button size="sm" iconOnly variant="ghost" aria-label="Excluir" icon={<Trash2 size={14} />} onClick={() => del(r.id, r.name)} />}
                      </div>
                    ))}
                  </div>
                )}
              </Async>
            ) : (
              <Async state={pros.state} reload={pros.reload}>
                {(rows) => rows.length === 0 ? <Empty title="Nenhuma mira de profissional disponível">Miras de pros aparecem quando um feed com fonte citada é conectado na Central Data Sync.</Empty> : (
                  <div className="list">
                    {rows.map((r) => (
                      <div key={r.playerId} className="list-item">
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="strong">{r.nickname} <span className="muted small">{r.teamName ?? ''}</span></div>
                          <SourceLine name={r.sourceName} url={r.sourceUrl} verifiedAt={r.verifiedAt} reliability={r.effectiveReliability} />
                        </div>
                        <Button size="sm" onClick={() => importCode(r.crosshairCode, `Mira de ${r.nickname}`)}>Usar</Button>
                      </div>
                    ))}
                  </div>
                )}
              </Async>
            )}
          </Card>
        </div>
        <div className="stack">
          <Card title="Ajustes">
            <div className="stack">
              <Field label="Nome"><input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
              <Field label="Estilo">
                <select className="select" value={x.style} onChange={(e) => set('style', Number(e.target.value))}>
                  {STYLE_LABELS.map((l, i) => <option key={l} value={i}>{i} · {l}</option>)}
                </select>
              </Field>
              <Slider label="Tamanho" value={x.size} min={0} max={10} step={0.1} onChange={(v) => set('size', v)} />
              <Slider label="Espessura" value={x.thickness} min={0} max={6} step={0.1} onChange={(v) => set('thickness', v)} />
              <Slider label="Espaçamento (gap)" value={x.gap} min={-10} max={10} step={0.5} onChange={(v) => set('gap', v)} />
              <div className="grid g2">
                <label className="check"><Toggle on={x.dot} onChange={(v) => set('dot', v)} label="Ponto central" /> Ponto central</label>
                <label className="check"><Toggle on={x.tStyle} onChange={(v) => set('tStyle', v)} label="Estilo T" /> Estilo T</label>
                <label className="check"><Toggle on={x.outline} onChange={(v) => set('outline', v)} label="Contorno" /> Contorno</label>
                <label className="check"><Toggle on={x.followRecoil} onChange={(v) => set('followRecoil', v)} label="Segue o recuo" /> Segue o recuo</label>
              </div>
              {x.outline && <Slider label="Espessura do contorno" value={x.outlineThickness} min={0} max={3} step={0.5} onChange={(v) => set('outlineThickness', v)} />}
              <Field label="Cor">
                <div className="row">
                  {PRESET_COLORS.map((c, i) => <button key={i} className={`swatch ${x.color === i ? 'sel' : ''}`} style={{ background: `rgb(${c.join(',')})` }} aria-label={`Cor ${i}`} onClick={() => set('color', i)} />)}
                  <button className={`swatch ${x.color === 5 ? 'sel' : ''}`} style={{ background: 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' }} aria-label="Cor personalizada" onClick={() => set('color', 5)} />
                  {x.color === 5 && (
                    <input type="color" aria-label="Escolher cor" value={`#${[cr, cg, cb].map((v) => v.toString(16).padStart(2, '0')).join('')}`}
                      onChange={(e) => { const h = e.target.value; setX((p) => ({ ...p, r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) })); }} />
                  )}
                </div>
              </Field>
              <label className="check"><Toggle on={x.useAlpha} onChange={(v) => set('useAlpha', v)} label="Usar transparência" /> Transparência</label>
              {x.useAlpha && <Slider label="Opacidade" value={x.alpha} min={0} max={255} step={1} onChange={(v) => set('alpha', v)} />}
            </div>
          </Card>
          <Card>
            <div className="stack">
              <Button variant="primary" icon={<Wand2 size={15} />} onClick={() => setApply(true)}>Aplicar ao CS2…</Button>
              <div className="grid g2">
                <Button icon={<Save size={15} />} loading={busy === 'save'} onClick={saveLib}>{editingId ? 'Salvar alterações' : 'Salvar na biblioteca'}</Button>
                <Button icon={<Copy size={15} />} onClick={() => copy(cfg, 'Comandos')}>Copiar comandos</Button>
              </div>
              <details>
                <summary className="small muted" style={{ cursor: 'pointer' }}>Ver comandos de console</summary>
                <pre className="code-block" style={{ marginTop: 8 }}>{cfg}</pre>
              </details>
            </div>
          </Card>
        </div>
      </div>
      {apply && <ApplyCfgModal title={`mira “${name}”`} body={cfg} onClose={() => setApply(false)} />}
    </div>
  );
}
