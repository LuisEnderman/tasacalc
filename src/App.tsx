import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Delete,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import {
  fetchOfficialRates,
  formatRateTimestamp,
  loadCachedRates,
  loadManualRate,
  saveManualRate,
  type StoredRates,
} from './services/ratesService';
import {
  appendDecimal,
  appendDigit,
  appendOperator,
  appendPercent,
  deleteLastChar,
  evaluateExpression,
  formatBsForClipboard,
  formatCurrencyVE,
  formatExpressionDisplay,
  formatRateVE,
  numberToExpression,
  type Operator,
} from './utils/calculator';

type RateMode = 'usd' | 'eur' | 'manual';
type ConversionDirection = 'foreignToBs' | 'bsToForeign';

interface KeyConfig {
  label: string;
  action: () => void;
  variant: 'digit' | 'function' | 'operator' | 'equals';
  ariaLabel?: string;
}

const IVA_MULTIPLIER = 1.16;

function triggerHaptic(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(10);
    }
  } catch {
    // Ignore unsupported vibration errors
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to legacy textarea copy for older Android WebViews
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export default function App() {
  const [rates, setRates] = useState<StoredRates | null>(() => loadCachedRates());
  const [rateMode, setRateMode] = useState<RateMode>('usd');
  const [manualRateInput, setManualRateInput] = useState<string>(() => {
    const saved = loadManualRate();
    if (saved) return saved;
    const cached = loadCachedRates();
    return cached?.usd ? String(cached.usd) : '';
  });
  const [isLoadingRates, setIsLoadingRates] = useState<boolean>(false);
  const [isOffline, setIsOffline] = useState<boolean>(false);

  const [expression, setExpression] = useState<string>('0');
  const [justEvaluated, setJustEvaluated] = useState<boolean>(false);
  const [direction, setDirection] = useState<ConversionDirection>('foreignToBs');
  const [applyIva, setApplyIva] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  const expressionScrollRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const refreshRates = useCallback(async () => {
    setIsLoadingRates(true);
    try {
      const result = await fetchOfficialRates();
      setRates(result.rates);
      setIsOffline(result.isOffline);
      setManualRateInput((prev) => {
        if (prev.trim() !== '') return prev;
        return result.rates?.usd ? String(result.rates.usd) : prev;
      });
    } finally {
      setIsLoadingRates(false);
    }
  }, []);

  useEffect(() => {
    void refreshRates();
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, [refreshRates]);

  useEffect(() => {
    if (expressionScrollRef.current) {
      expressionScrollRef.current.scrollLeft = expressionScrollRef.current.scrollWidth;
    }
  }, [expression]);

  const parsedManualRate = useMemo(() => {
    const normalized = manualRateInput.replace(',', '.').trim();
    const num = Number.parseFloat(normalized);
    return Number.isFinite(num) && num > 0 ? num : 0;
  }, [manualRateInput]);

  const activeRate = useMemo(() => {
    if (rateMode === 'usd') return rates?.usd ?? 0;
    if (rateMode === 'eur') return rates?.eur ?? 0;
    return parsedManualRate;
  }, [rateMode, rates, parsedManualRate]);

  const foreignCode = rateMode === 'eur' ? 'EUR' : 'USD';
  const foreignSymbol = rateMode === 'eur' ? '€' : '$';

  const evaluation = useMemo(() => evaluateExpression(expression), [expression]);

  const { convertedAmount, exactBsAmount } = useMemo(() => {
    if (evaluation.isError) {
      return { convertedAmount: 0, exactBsAmount: 0 };
    }

    const baseVal = evaluation.value;

    if (direction === 'foreignToBs') {
      const rawBs = activeRate > 0 ? baseVal * activeRate : 0;
      const finalBs = applyIva ? rawBs * IVA_MULTIPLIER : rawBs;
      return {
        convertedAmount: finalBs,
        exactBsAmount: finalBs,
      };
    }

    const rawForeign = activeRate > 0 ? baseVal / activeRate : 0;
    const finalForeign = applyIva ? rawForeign * IVA_MULTIPLIER : rawForeign;
    const bsWithOptionalIva = applyIva ? baseVal * IVA_MULTIPLIER : baseVal;

    return {
      convertedAmount: finalForeign,
      exactBsAmount: bsWithOptionalIva,
    };
  }, [evaluation, direction, activeRate, applyIva]);

  const handleDigit = useCallback(
    (digit: string) => {
      triggerHaptic();
      setExpression((prev) => appendDigit(prev, digit, justEvaluated));
      setJustEvaluated(false);
    },
    [justEvaluated]
  );

  const handleDecimal = useCallback(() => {
    triggerHaptic();
    setExpression((prev) => appendDecimal(prev, justEvaluated));
    setJustEvaluated(false);
  }, [justEvaluated]);

  const handleOperator = useCallback((op: Operator) => {
    triggerHaptic();
    setExpression((prev) => appendOperator(prev, op));
    setJustEvaluated(false);
  }, []);

  const handlePercent = useCallback(() => {
    triggerHaptic();
    setExpression((prev) => appendPercent(prev));
    setJustEvaluated(false);
  }, []);

  const handleBackspace = useCallback(() => {
    triggerHaptic();
    if (justEvaluated) {
      setExpression('0');
      setJustEvaluated(false);
      return;
    }
    setExpression((prev) => deleteLastChar(prev));
  }, [justEvaluated]);

  const handleClear = useCallback(() => {
    triggerHaptic();
    setExpression('0');
    setJustEvaluated(false);
  }, []);

  const handleEquals = useCallback(() => {
    triggerHaptic();
    const res = evaluateExpression(expression);
    if (res.isError) {
      setExpression('0');
      setJustEvaluated(false);
      return;
    }
    setExpression(numberToExpression(res.value));
    setJustEvaluated(true);
  }, [expression]);

  // Keyboard support for desktop testing and external keypads
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === '.' || e.key === ',') {
        e.preventDefault();
        handleDecimal();
      } else if (e.key === '+') {
        e.preventDefault();
        handleOperator('+');
      } else if (e.key === '-') {
        e.preventDefault();
        handleOperator('-');
      } else if (e.key === '*' || e.key.toLowerCase() === 'x') {
        e.preventDefault();
        handleOperator('×');
      } else if (e.key === '/') {
        e.preventDefault();
        handleOperator('÷');
      } else if (e.key === '%') {
        e.preventDefault();
        handlePercent();
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleEquals();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape' || e.key.toLowerCase() === 'c') {
        e.preventDefault();
        handleClear();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleDigit,
    handleDecimal,
    handleOperator,
    handlePercent,
    handleEquals,
    handleBackspace,
    handleClear,
  ]);

  const handleManualRateChange = (raw: string) => {
    const cleaned = raw.replace(/[^0-9.,]/g, '');
    setManualRateInput(cleaned);
    saveManualRate(cleaned);
  };

  const handleSwapDirection = () => {
    triggerHaptic();
    setDirection((prev) =>
      prev === 'foreignToBs' ? 'bsToForeign' : 'foreignToBs'
    );
  };

  const handleToggleIva = () => {
    triggerHaptic();
    setApplyIva((prev) => !prev);
  };

  const handleCopyBs = async () => {
    triggerHaptic();
    const formatted = formatBsForClipboard(exactBsAmount);
    const ok = await copyTextToClipboard(formatted);
    if (ok) {
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
      }, 1800);
    }
  };

  const keys: KeyConfig[] = [
    // Fila 1
    { label: 'C', action: handleClear, variant: 'function', ariaLabel: 'Limpiar' },
    { label: '⌫', action: handleBackspace, variant: 'function', ariaLabel: 'Borrar' },
    { label: '%', action: handlePercent, variant: 'function', ariaLabel: 'Porcentaje' },
    { label: '÷', action: () => handleOperator('÷'), variant: 'operator', ariaLabel: 'Dividir' },
    // Fila 2
    { label: '7', action: () => handleDigit('7'), variant: 'digit' },
    { label: '8', action: () => handleDigit('8'), variant: 'digit' },
    { label: '9', action: () => handleDigit('9'), variant: 'digit' },
    { label: '×', action: () => handleOperator('×'), variant: 'operator', ariaLabel: 'Multiplicar' },
    // Fila 3
    { label: '4', action: () => handleDigit('4'), variant: 'digit' },
    { label: '5', action: () => handleDigit('5'), variant: 'digit' },
    { label: '6', action: () => handleDigit('6'), variant: 'digit' },
    { label: '-', action: () => handleOperator('-'), variant: 'operator', ariaLabel: 'Restar' },
    // Fila 4
    { label: '1', action: () => handleDigit('1'), variant: 'digit' },
    { label: '2', action: () => handleDigit('2'), variant: 'digit' },
    { label: '3', action: () => handleDigit('3'), variant: 'digit' },
    { label: '+', action: () => handleOperator('+'), variant: 'operator', ariaLabel: 'Sumar' },
    // Fila 5
    { label: '00', action: () => handleDigit('00'), variant: 'digit' },
    { label: '0', action: () => handleDigit('0'), variant: 'digit' },
    { label: '.', action: handleDecimal, variant: 'digit', ariaLabel: 'Punto decimal' },
    { label: '=', action: handleEquals, variant: 'equals', ariaLabel: 'Igual' },
  ];

  const formattedExpression = formatExpressionDisplay(expression);
  const expressionFontSize =
    formattedExpression.length > 20
      ? 'text-2xl'
      : formattedExpression.length > 13
        ? 'text-3xl'
        : 'text-4xl sm:text-[2.6rem]';

  const lastUpdatedLabel = formatRateTimestamp(
    rates?.fechaActualizacion || rates?.lastFetchedAt
  );

  const inputCurrencyBadge = direction === 'foreignToBs' ? foreignCode : 'Bs.';
  const outputCurrencyBadge = direction === 'foreignToBs' ? 'Bs.' : foreignCode;

  return (
    <main className="h-[100dvh] w-full overflow-hidden select-none touch-manipulation bg-[#09090b] text-[#fafafa] flex justify-center">
      <div className="w-full max-w-md h-full flex flex-col px-3.5 safe-top safe-bottom">
        {/* ZONA SUPERIOR (42% - VISOR) */}
        <section className="h-[42%] min-h-0 flex flex-col justify-between pb-2.5 gap-1.5">
          {/* Top bar: Segmented control + Refresh */}
          <header className="flex items-center gap-2 pt-0.5 shrink-0">
            <div
              role="tablist"
              aria-label="Selector de tasa"
              className="flex-1 grid grid-cols-3 bg-[#18181b] border border-[#27272a] rounded-xl p-1 gap-1"
            >
              {(
                [
                  { id: 'usd', label: 'BCV USD' },
                  { id: 'eur', label: 'BCV EUR' },
                  { id: 'manual', label: 'Manual' },
                ] as const
              ).map((tab) => {
                const isActive = rateMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      triggerHaptic();
                      setRateMode(tab.id);
                    }}
                    className={`h-8 rounded-lg text-xs font-semibold tracking-tight transition-colors ${
                      isActive
                        ? 'bg-[#a855f7] text-[#fafafa] shadow-sm'
                        : 'text-[#a1a1aa] active:bg-[#27272a] active:text-[#fafafa]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic();
                void refreshRates();
              }}
              disabled={isLoadingRates}
              aria-label="Actualizar tasas"
              className="h-10 w-10 shrink-0 flex items-center justify-center rounded-xl bg-[#18181b] border border-[#27272a] text-[#a1a1aa] active:bg-[#27272a] active:text-[#fafafa] disabled:opacity-60 transition-colors"
            >
              <RefreshCw
                className={`w-4 h-4 ${isLoadingRates ? 'animate-spin text-[#a855f7]' : ''}`}
              />
            </button>
          </header>

          {/* Rate bar & Offline indicator */}
          <div className="flex items-center justify-between gap-2 min-h-[28px] shrink-0">
            {rateMode === 'manual' ? (
              <div className="flex items-center gap-2 text-xs text-[#a1a1aa]">
                <span className="font-medium text-[#fafafa] tabular-nums">1 USD =</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={manualRateInput}
                  onChange={(e) => handleManualRateChange(e.target.value)}
                  placeholder="0.00"
                  aria-label="Tasa manual en bolívares"
                  className="w-24 h-7 px-2 rounded-lg bg-[#18181b] border border-[#27272a] focus:border-[#a855f7] focus:outline-none text-[#fafafa] text-xs font-semibold tabular-nums"
                />
                <span className="text-[#a1a1aa] font-medium">Bs.</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-xs text-[#a1a1aa] tabular-nums truncate">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#a855f7] shrink-0" />
                <span className="font-medium text-[#fafafa]">
                  1 {foreignCode} = {activeRate > 0 ? `${formatRateVE(activeRate)} Bs.` : '---'}
                </span>
              </div>
            )}

            {isOffline && rateMode !== 'manual' ? (
              <div className="flex items-center gap-1 text-[11px] text-amber-400/90 tabular-nums truncate">
                <WifiOff className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  Offline • Última tasa: {lastUpdatedLabel}
                </span>
              </div>
            ) : rateMode !== 'manual' && rates ? (
              <span className="text-[11px] text-[#a1a1aa] tabular-nums shrink-0">
                {lastUpdatedLabel}
              </span>
            ) : null}
          </div>

          {/* Expression & live subtotal display */}
          <div className="flex-1 min-h-0 flex flex-col justify-end items-end px-1 overflow-hidden">
            <div className="w-full flex items-baseline justify-end gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#a1a1aa] shrink-0">
                {inputCurrencyBadge}
              </span>
              <div
                ref={expressionScrollRef}
                className="max-w-full overflow-x-auto no-scrollbar whitespace-nowrap text-right"
              >
                <span
                  className={`${expressionFontSize} font-bold tracking-tight tabular-nums text-[#fafafa] leading-none`}
                >
                  {formattedExpression}
                </span>
              </div>
            </div>

            <div className="h-6 flex items-center justify-end mt-0.5">
              {evaluation.isError ? (
                <span className="text-sm font-medium text-rose-400 tabular-nums">
                  Error de cálculo
                </span>
              ) : evaluation.hasOperator ? (
                <span className="text-sm font-medium text-[#a1a1aa] tabular-nums">
                  = {formatCurrencyVE(evaluation.value)} {inputCurrencyBadge}
                </span>
              ) : (
                <span className="text-xs text-[#a1a1aa]/60 tabular-nums">
                  {direction === 'foreignToBs'
                    ? `Calculando en ${foreignCode}`
                    : 'Calculando en Bolívares'}
                </span>
              )}
            </div>
          </div>

          {/* Simultaneous conversion card + Quick controls (+16% IVA & Copiar Bs.) */}
          <div className="shrink-0 bg-[#18181b] border border-[#27272a] rounded-2xl px-3 py-2 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleSwapDirection}
                aria-label={`Intercambiar moneda (${foreignCode} y Bs.)`}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#09090b] border border-[#27272a] text-xs font-semibold text-[#fafafa] active:bg-[#27272a] transition-colors shrink-0"
              >
                <span>{direction === 'foreignToBs' ? foreignCode : 'Bs.'}</span>
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#a855f7]" />
                <span>{direction === 'foreignToBs' ? 'Bs.' : foreignCode}</span>
              </button>

              <div className="text-right min-w-0 flex-1">
                <div className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums text-[#a855f7] truncate leading-tight">
                  {direction === 'foreignToBs' ? (
                    <>
                      {formatCurrencyVE(convertedAmount)}{' '}
                      <span className="text-sm font-semibold text-[#a855f7]/80">Bs.</span>
                    </>
                  ) : (
                    <>
                      <span className="text-sm font-semibold text-[#a855f7]/80 mr-0.5">
                        {foreignSymbol}
                      </span>
                      {formatCurrencyVE(convertedAmount)}{' '}
                      <span className="text-xs font-semibold text-[#a855f7]/80">
                        {outputCurrencyBadge}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Quick controls row: +16% IVA switch + Copiar Bs. */}
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#27272a]/80">
              <button
                type="button"
                role="switch"
                aria-checked={applyIva}
                onClick={handleToggleIva}
                className="flex items-center gap-2 py-0.5 text-xs font-medium text-[#a1a1aa] active:opacity-80"
              >
                <span
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                    applyIva ? 'bg-[#a855f7]' : 'bg-[#27272a]'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 rounded-full bg-[#fafafa] transition-transform ${
                      applyIva ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </span>
                <span className={applyIva ? 'text-[#fafafa] font-semibold' : 'text-[#a1a1aa]'}>
                  +16% IVA
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyBs()}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-colors tabular-nums ${
                  copied
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-[#09090b] text-[#fafafa] border border-[#27272a] active:bg-[#a855f7] active:border-[#a855f7]'
                }`}
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>¡Copiado!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#a855f7]" />
                    <span>Copiar Bs.</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </section>

        {/* ZONA INFERIOR (58% - TECLADO TÁCTIL 4x5) */}
        <section
          aria-label="Teclado numérico"
          className="h-[58%] pt-1 pb-1 grid grid-cols-4 grid-rows-5 gap-2"
        >
          {keys.map((key) => {
            const baseClasses =
              'h-full w-full rounded-2xl flex items-center justify-center font-semibold transition-transform duration-75 active:scale-[0.95] tabular-nums';

            const variantClasses =
              key.variant === 'equals'
                ? 'bg-[#a855f7] border border-[#a855f7] text-[#fafafa] text-3xl active:bg-[#9333ea] shadow-md shadow-[#a855f7]/20'
                : key.variant === 'operator'
                  ? 'bg-[#18181b] border border-[#27272a] text-[#a855f7] text-3xl active:bg-[#a855f7]/20'
                  : key.variant === 'function'
                    ? 'bg-[#18181b] border border-[#27272a] text-[#a1a1aa] text-xl active:bg-[#27272a] active:text-[#fafafa]'
                    : 'bg-[#18181b] border border-[#27272a] text-[#fafafa] text-2xl active:bg-[#27272a]';

            return (
              <button
                key={key.label}
                type="button"
                onClick={key.action}
                aria-label={key.ariaLabel ?? key.label}
                className={`${baseClasses} ${variantClasses}`}
              >
                {key.label === '⌫' ? (
                  <Delete className="w-6 h-6" strokeWidth={2} />
                ) : (
                  key.label
                )}
              </button>
            );
          })}
        </section>
      </div>
    </main>
  );
}
