export type Operator = '+' | '-' | '×' | '÷';

export interface EvaluationResult {
  value: number;
  hasOperator: boolean;
  isError: boolean;
}

type Token =
  | { type: 'number'; value: number; isPercent: boolean }
  | { type: 'op'; value: Operator };

const OPERATORS = new Set<string>(['+', '-', '×', '÷']);

export function isOperator(char: string): char is Operator {
  return OPERATORS.has(char);
}

/**
 * Normalizes floating-point precision noise (e.g. 0.1 + 0.2 -> 0.3).
 */
export function cleanFloat(num: number): number {
  if (!Number.isFinite(num)) return num;
  if (Object.is(num, -0) || Math.abs(num) < 1e-12) return 0;
  return Number(num.toPrecision(12));
}

function tokenize(expression: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  const len = expression.length;

  while (i < len) {
    const ch = expression[i];

    if (ch === ' ') {
      i++;
      continue;
    }

    const expectNumber =
      tokens.length === 0 || tokens[tokens.length - 1].type === 'op';

    if (
      (ch >= '0' && ch <= '9') ||
      ch === '.' ||
      (ch === '-' && expectNumber)
    ) {
      let numStr = '';
      if (ch === '-') {
        numStr += '-';
        i++;
      }

      let hasDot = false;
      while (i < len) {
        const c = expression[i];
        if (c >= '0' && c <= '9') {
          numStr += c;
          i++;
        } else if (c === '.' && !hasDot) {
          hasDot = true;
          numStr += c;
          i++;
        } else {
          break;
        }
      }

      if (numStr === '' || numStr === '-' || numStr === '.' || numStr === '-.') {
        return null;
      }

      let isPercent = false;
      if (i < len && expression[i] === '%') {
        isPercent = true;
        i++;
      }

      const parsed = Number.parseFloat(numStr);
      if (!Number.isFinite(parsed)) return null;

      tokens.push({ type: 'number', value: parsed, isPercent });
      continue;
    }

    if (isOperator(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }

    return null;
  }

  return tokens;
}

/**
 * Evaluates chained arithmetic expressions supporting +, -, ×, ÷ and %.
 * Respects standard precedence (×, ÷ before +, -).
 * For +/-, percentage acts relative to the accumulated left operand (e.g. 100 + 16% = 116).
 * For ×/÷ or standalone, percentage divides by 100 (e.g. 200 × 10% = 20).
 * Trailing incomplete operators are ignored so live evaluation stays smooth while typing.
 */
export function evaluateExpression(rawExpression: string): EvaluationResult {
  const trimmed = rawExpression.trim();
  if (!trimmed || trimmed === '-' || trimmed === '.') {
    return { value: 0, hasOperator: false, isError: false };
  }

  // Strip trailing incomplete operators or trailing dot for live preview
  let sanitized = trimmed;
  while (sanitized.length > 0 && isOperator(sanitized[sanitized.length - 1])) {
    sanitized = sanitized.slice(0, -1);
  }
  if (sanitized.endsWith('.')) {
    sanitized = sanitized.slice(0, -1);
  }

  if (!sanitized || sanitized === '-') {
    return { value: 0, hasOperator: false, isError: false };
  }

  const tokens = tokenize(sanitized);
  if (!tokens || tokens.length === 0) {
    return { value: 0, hasOperator: false, isError: true };
  }

  const hasOperator =
    tokens.some((t) => t.type === 'op') ||
    tokens.some((t) => t.type === 'number' && t.isPercent);

  // First pass: resolve × and ÷ left-to-right, preserving percent metadata for +/- terms
  type AdditiveTerm = {
    op: '+' | '-';
    value: number;
    isPercent: boolean;
  };

  const terms: AdditiveTerm[] = [];
  let idx = 0;

  while (idx < tokens.length) {
    let termOp: '+' | '-' = '+';
    if (tokens[idx].type === 'op') {
      const opVal = (tokens[idx] as { type: 'op'; value: Operator }).value;
      if (opVal !== '+' && opVal !== '-') {
        return { value: 0, hasOperator, isError: true };
      }
      termOp = opVal;
      idx++;
    }

    const first = tokens[idx];
    if (!first || first.type !== 'number') {
      return { value: 0, hasOperator, isError: true };
    }
    idx++;

    // Check if this term has × or ÷ chained
    const hasMulDiv =
      idx < tokens.length &&
      tokens[idx].type === 'op' &&
      ((tokens[idx] as { type: 'op'; value: Operator }).value === '×' ||
        (tokens[idx] as { type: 'op'; value: Operator }).value === '÷');

    if (!hasMulDiv) {
      terms.push({
        op: termOp,
        value: first.value,
        isPercent: first.isPercent,
      });
      continue;
    }

    let acc = first.isPercent ? first.value / 100 : first.value;

    while (
      idx < tokens.length &&
      tokens[idx].type === 'op' &&
      ((tokens[idx] as { type: 'op'; value: Operator }).value === '×' ||
        (tokens[idx] as { type: 'op'; value: Operator }).value === '÷')
    ) {
      const mulOp = (tokens[idx] as { type: 'op'; value: Operator }).value;
      idx++;
      const next = tokens[idx];
      if (!next || next.type !== 'number') {
        return { value: 0, hasOperator, isError: true };
      }
      idx++;

      const rhs = next.isPercent ? next.value / 100 : next.value;
      if (mulOp === '×') {
        acc = acc * rhs;
      } else {
        if (rhs === 0) {
          return { value: 0, hasOperator, isError: true };
        }
        acc = acc / rhs;
      }
    }

    terms.push({
      op: termOp,
      value: acc,
      isPercent: false,
    });
  }

  // Second pass: combine additive terms left-to-right
  let total = 0;
  for (let t = 0; t < terms.length; t++) {
    const term = terms[t];
    if (t === 0) {
      const val = term.isPercent ? term.value / 100 : term.value;
      total = term.op === '-' ? -val : val;
    } else {
      const delta = term.isPercent ? (total * term.value) / 100 : term.value;
      total = term.op === '+' ? total + delta : total - delta;
    }
  }

  const cleaned = cleanFloat(total);
  if (!Number.isFinite(cleaned)) {
    return { value: 0, hasOperator, isError: true };
  }

  return {
    value: cleaned,
    hasOperator,
    isError: false,
  };
}

/**
 * Extracts the current trailing number segment in the expression.
 */
function getCurrentNumberSegment(expr: string): string {
  let i = expr.length - 1;
  while (i >= 0 && !isOperator(expr[i])) {
    i--;
  }
  return expr.slice(i + 1);
}

export function appendDigit(expr: string, digit: string, justEvaluated: boolean): string {
  if (justEvaluated) {
    return digit === '00' ? '0' : digit;
  }

  if (expr === '0') {
    return digit === '00' || digit === '0' ? '0' : digit;
  }

  // After %, typing a digit implies multiplication
  if (expr.endsWith('%')) {
    return expr + '×' + (digit === '00' ? '0' : digit);
  }

  const segment = getCurrentNumberSegment(expr);

  // Prevent leading zeros like 00 or 05
  if (segment === '0') {
    if (digit === '0' || digit === '00') return expr;
    return expr.slice(0, -1) + digit;
  }

  if (segment === '' && digit === '00') {
    return expr + '0';
  }

  // Limit expression length to avoid absurd overflow
  if (expr.length >= 40) return expr;

  return expr + digit;
}

export function appendDecimal(expr: string, justEvaluated: boolean): string {
  if (justEvaluated) {
    return '0.';
  }

  if (expr.endsWith('%')) {
    return expr + '×0.';
  }

  const segment = getCurrentNumberSegment(expr);
  if (segment.includes('.')) {
    return expr;
  }

  if (segment === '' || expr === '' || isOperator(expr[expr.length - 1])) {
    return expr + '0.';
  }

  return expr + '.';
}

export function appendOperator(expr: string, op: Operator): string {
  if (expr === '' || expr === '-') {
    return op === '-' ? '-' : '0' + op;
  }

  if (expr.endsWith('.')) {
    return expr.slice(0, -1) + op;
  }

  const last = expr[expr.length - 1];
  if (isOperator(last)) {
    // Allow replacing trailing operator cleanly
    if (expr.length === 1 && last === '-') {
      return op === '-' ? '-' : '0' + op;
    }
    return expr.slice(0, -1) + op;
  }

  if (expr.length >= 40) return expr;

  return expr + op;
}

export function appendPercent(expr: string): string {
  if (!expr || expr === '-') return expr;
  const last = expr[expr.length - 1];
  if (isOperator(last) || last === '%' || last === '.') {
    return expr;
  }
  return expr + '%';
}

export function deleteLastChar(expr: string): string {
  if (expr.length <= 1) return '0';
  const next = expr.slice(0, -1);
  if (next === '' || next === '-') return '0';
  return next;
}

/**
 * Formats expression with thin spacing around operators for clean visual display.
 */
export function formatExpressionDisplay(expr: string): string {
  return expr.replace(/([+\-×÷])/g, (match, _p1, offset: number) => {
    if (offset === 0 && match === '-') return '-';
    return ` ${match} `;
  });
}

/**
 * Formats a currency amount in es-VE style (1.450,25).
 */
export function formatCurrencyVE(amount: number, maxDecimals = 2): string {
  if (!Number.isFinite(amount)) return '0,00';
  return new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: maxDecimals,
  }).format(amount);
}

/**
 * Formats an exchange rate cleanly (e.g. 46,85 or 46,8512).
 */
export function formatRateVE(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return '0,00';
  return new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(rate);
}

/**
 * Formats exact bolívares for clipboard (2 decimals, dot separator, no thousands: e.g. 1450.25).
 */
export function formatBsForClipboard(amount: number): string {
  if (!Number.isFinite(amount)) return '0.00';
  return cleanFloat(amount).toFixed(2);
}

/**
 * Formats a numeric value cleanly as a calculator expression string after pressing '='.
 */
export function numberToExpression(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const cleaned = cleanFloat(value);
  // Avoid scientific notation for reasonable numbers
  if (Math.abs(cleaned) < 1e12 && Math.abs(cleaned) >= 1e-6) {
    return String(Number(cleaned.toFixed(6)));
  }
  return String(cleaned);
}
