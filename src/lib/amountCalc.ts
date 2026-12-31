/**
 * Safe inline arithmetic evaluator for AmountField mini-calculator.
 * Zero eval / Function usage; supports Persian/Arabic/ASCII digits and + - × ÷.
 */

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹'
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'

export function normalizeCalcExpr(input: string): string {
  let out = ''
  for (const ch of input) {
    const pIdx = PERSIAN_DIGITS.indexOf(ch)
    if (pIdx >= 0) {
      out += String(pIdx)
      continue
    }
    const aIdx = ARABIC_DIGITS.indexOf(ch)
    if (aIdx >= 0) {
      out += String(aIdx)
      continue
    }
    if (ch === ',' || ch === '٬' || ch === ' ' || ch === '\u00A0' || ch === '\u200C') continue
    if (ch === '٫') {
      out += '.'
      continue
    }
    if (ch === '−' || ch === '–' || ch === '—') {
      out += '-'
      continue
    }
    if (ch === '×' || ch === 'x' || ch === 'X' || ch === '·') {
      out += '*'
      continue
    }
    if (ch === '÷') {
      out += '/'
      continue
    }
    out += ch
  }
  return out
}

export function hasCalcOperator(input: string): boolean {
  const norm = normalizeCalcExpr(input)
  return /[+\-*/]/.test(norm.replace(/^-/, ''))
}

type Token = { type: 'num'; value: number } | { type: 'op'; value: '+' | '-' | '*' | '/' }

function tokenize(expr: string): Token[] | null {
  const tokens: Token[] = []
  let i = 0
  const s = expr
  while (i < s.length) {
    const ch = s[i]
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      // Allow leading unary minus only on first number or after an operator
      if (ch === '-' && (tokens.length === 0 || tokens[tokens.length - 1].type === 'op')) {
        let j = i + 1
        let numStr = '-'
        let dotCount = 0
        while (j < s.length && (/[0-9]/.test(s[j]) || (s[j] === '.' && dotCount === 0))) {
          if (s[j] === '.') dotCount++
          numStr += s[j]
          j++
        }
        if (numStr === '-' || numStr === '-.') return null
        const val = Number(numStr)
        if (!Number.isFinite(val)) return null
        tokens.push({ type: 'num', value: val })
        i = j
        continue
      }
      if (tokens.length === 0 || tokens[tokens.length - 1].type === 'op') return null
      tokens.push({ type: 'op', value: ch })
      i++
      continue
    }
    if (/[0-9.]/.test(ch)) {
      let j = i
      let numStr = ''
      let dotCount = 0
      while (j < s.length && (/[0-9]/.test(s[j]) || (s[j] === '.' && dotCount === 0))) {
        if (s[j] === '.') dotCount++
        numStr += s[j]
        j++
      }
      if (numStr === '.') return null
      const val = Number(numStr)
      if (!Number.isFinite(val)) return null
      tokens.push({ type: 'num', value: val })
      i = j
      continue
    }
    return null
  }
  return tokens
}

/**
 * Evaluates a linear arithmetic expression (+, -, *, /) with standard precedence.
 * Trailing operator is trimmed gracefully so live previews feel smooth.
 * Returns a non-negative integer capped at MAX_SAFE_INTEGER, or null on invalid input.
 */
export function evaluateAmountExpr(input: string): number | null {
  let norm = normalizeCalcExpr(input).trim()
  if (!norm) return null
  // Ignore trailing operator while user is still typing
  norm = norm.replace(/[+\-*/]+$/, '')
  if (!norm) return null
  const tokens = tokenize(norm)
  if (!tokens || tokens.length === 0) return null

  // Pass 1: handle * and /
  const pass1: Token[] = []
  let i = 0
  while (i < tokens.length) {
    const tok = tokens[i]
    if (tok.type === 'op' && (tok.value === '*' || tok.value === '/')) {
      const prev = pass1.pop()
      const next = tokens[i + 1]
      if (!prev || prev.type !== 'num' || !next || next.type !== 'num') return null
      if (tok.value === '/') {
        if (next.value === 0) return null
        pass1.push({ type: 'num', value: prev.value / next.value })
      } else {
        pass1.push({ type: 'num', value: prev.value * next.value })
      }
      i += 2
      continue
    }
    pass1.push(tok)
    i++
  }

  // Pass 2: handle + and -
  let total = pass1[0]?.type === 'num' ? pass1[0].value : NaN
  for (let k = 1; k < pass1.length; k += 2) {
    const op = pass1[k]
    const rhs = pass1[k + 1]
    if (!op || op.type !== 'op' || !rhs || rhs.type !== 'num') return null
    total = op.value === '+' ? total + rhs.value : total - rhs.value
  }

  if (!Number.isFinite(total)) return null
  const rounded = Math.round(total)
  if (rounded < 0) return 0
  return Math.min(rounded, Number.MAX_SAFE_INTEGER)
}
