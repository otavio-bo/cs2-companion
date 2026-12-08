const dtf = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const df = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });
const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : dtf.format(d);
}

export function formatDay(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : df.format(d);
}

/** "há 5 minutos", "em 2 horas". */
export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return iso;
  const diff = (t - now) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return 'agora';
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['minute', 60], ['hour', 3600], ['day', 86400], ['month', 2592000], ['year', 31536000]];
  let unit: Intl.RelativeTimeFormatUnit = 'minute';
  let value = diff / 60;
  for (const [u, s] of units) {
    if (abs >= s) { unit = u; value = diff / s; }
  }
  return rtf.format(Math.round(value), unit);
}

export function num(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return v.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function minutesLabel(m: number): string {
  if (m % 1440 === 0) return m === 1440 ? 'diariamente' : `a cada ${m / 1440} dias`;
  if (m % 60 === 0) return m === 60 ? 'a cada hora' : `a cada ${m / 60} horas`;
  return `a cada ${m} min`;
}

export const MAP_NAMES: Record<string, string> = {
  de_mirage: 'Mirage', de_inferno: 'Inferno', de_dust2: 'Dust II', de_ancient: 'Ancient', de_nuke: 'Nuke',
  de_anubis: 'Anubis', de_cache: 'Cache', de_overpass: 'Overpass', de_vertigo: 'Vertigo', de_train: 'Train',
};
export const mapName = (id: string | null | undefined) => (id ? MAP_NAMES[id] ?? id.replace(/^de_/, '') : '—');

export function initials(name: string | null | undefined): string {
  if (!name) return '?';
  return name.replace(/[^\p{L}\p{N} ]/gu, '').trim().slice(0, 2).toUpperCase() || '?';
}

/** "BR" → 🇧🇷 (bandeira por indicador regional; cai no código se o sistema não tiver a fonte). */
export function flag(cc: string | null | undefined): string {
  if (!cc || cc.length !== 2) return '';
  return cc.toUpperCase().replace(/./g, (c) => String.fromCodePoint(127397 + c.charCodeAt(0)));
}
