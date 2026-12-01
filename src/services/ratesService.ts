export const RATES_STORAGE_KEY = 'tasacalc_rates';
const MANUAL_RATE_STORAGE_KEY = 'tasacalc_manual_rate';

const USD_API_URL = 'https://ve.dolarapi.com/v1/dolares/oficial';
const EUR_API_URL = 'https://ve.dolarapi.com/v1/euros/oficial';
const FETCH_TIMEOUT_MS = 5000;

export interface StoredRates {
  usd: number;
  eur: number;
  fechaActualizacion: string;
  lastFetchedAt: string;
}

export interface FetchRatesResult {
  rates: StoredRates | null;
  isOffline: boolean;
}

interface DolarApiResponse {
  promedio?: number;
  venta?: number | null;
  compra?: number | null;
  fechaActualizacion?: string;
}

function isValidNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function loadCachedRates(): StoredRates | null {
  try {
    const raw = localStorage.getItem(RATES_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredRates>;

    const usd = isValidNumber(parsed.usd) ? parsed.usd : 0;
    const eur = isValidNumber(parsed.eur) ? parsed.eur : 0;

    if (usd === 0 && eur === 0) return null;

    return {
      usd,
      eur,
      fechaActualizacion:
        typeof parsed.fechaActualizacion === 'string'
          ? parsed.fechaActualizacion
          : '',
      lastFetchedAt:
        typeof parsed.lastFetchedAt === 'string'
          ? parsed.lastFetchedAt
          : '',
    };
  } catch {
    return null;
  }
}

export function saveCachedRates(rates: StoredRates): void {
  try {
    localStorage.setItem(RATES_STORAGE_KEY, JSON.stringify(rates));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function loadManualRate(): string {
  try {
    return localStorage.getItem(MANUAL_RATE_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveManualRate(value: string): void {
  try {
    localStorage.setItem(MANUAL_RATE_STORAGE_KEY, value);
  } catch {
    // Ignore storage errors
  }
}

async function fetchSingleRate(
  url: string
): Promise<{ rate: number; fechaActualizacion: string }> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
      cache: 'no-store',
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = (await response.json()) as DolarApiResponse;
    const rate = isValidNumber(data.promedio)
      ? data.promedio
      : isValidNumber(data.venta)
        ? data.venta
        : isValidNumber(data.compra)
          ? data.compra
          : null;

    if (rate === null) {
      throw new Error('Invalid rate payload');
    }

    return {
      rate,
      fechaActualizacion:
        typeof data.fechaActualizacion === 'string'
          ? data.fechaActualizacion
          : new Date().toISOString(),
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function fetchOfficialRates(): Promise<FetchRatesResult> {
  const cached = loadCachedRates();

  const [usdResult, eurResult] = await Promise.allSettled([
    fetchSingleRate(USD_API_URL),
    fetchSingleRate(EUR_API_URL),
  ]);

  const usdOk = usdResult.status === 'fulfilled' ? usdResult.value : null;
  const eurOk = eurResult.status === 'fulfilled' ? eurResult.value : null;

  if (!usdOk && !eurOk) {
    return {
      rates: cached,
      isOffline: true,
    };
  }

  const nowIso = new Date().toISOString();
  const updated: StoredRates = {
    usd: usdOk?.rate ?? cached?.usd ?? 0,
    eur: eurOk?.rate ?? cached?.eur ?? 0,
    fechaActualizacion:
      usdOk?.fechaActualizacion ??
      eurOk?.fechaActualizacion ??
      cached?.fechaActualizacion ??
      nowIso,
    lastFetchedAt: nowIso,
  };

  saveCachedRates(updated);

  return {
    rates: updated,
    isOffline: false,
  };
}

export function formatRateTimestamp(isoString: string | null | undefined): string {
  if (!isoString) return 'Sin fecha';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'Sin fecha';

  try {
    return new Intl.DateTimeFormat('es-VE', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}
