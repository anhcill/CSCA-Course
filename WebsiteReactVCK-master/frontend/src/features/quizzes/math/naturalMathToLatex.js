/**
 * Converts everyday Casio / Word / plaintext math expressions into clean LaTeX
 * for teachers who do not know LaTeX syntax.
 * Safe on already-valid LaTeX (passes through existing \frac, \sqrt, etc.).
 */

function stripOuterParens(expr) {
  const s = String(expr || "").trim();
  if (!s.startsWith("(") || !s.endsWith(")")) return s;
  let depth = 0;
  for (let i = 0; i < s.length; i += 1) {
    if (s[i] === "(") depth += 1;
    else if (s[i] === ")") depth -= 1;
    if (depth === 0 && i < s.length - 1) return s;
  }
  return depth === 0 ? s.slice(1, -1).trim() : s;
}

function readBalancedGroup(str, startIndex) {
  const open = str[startIndex];
  const close = open === "(" ? ")" : open === "[" ? "]" : open === "{" ? "}" : "";
  if (!close) return null;
  let depth = 0;
  for (let i = startIndex; i < str.length; i += 1) {
    if (str[i] === open) depth += 1;
    else if (str[i] === close) depth -= 1;
    if (depth === 0) {
      return { content: str.slice(startIndex + 1, i), endIndex: i + 1 };
    }
  }
  return null;
}

function replaceFunctionCall(input, fnPattern, formatter) {
  let result = input;
  const re = new RegExp(`\\b(?:${fnPattern})\\s*\\(`, "gi");
  let safety = 0;
  while (safety < 40) {
    safety += 1;
    re.lastIndex = 0;
    const match = re.exec(result);
    if (!match) break;
    const parenIndex = result.indexOf("(", match.index);
    const group = readBalancedGroup(result, parenIndex);
    if (!group) break;
    const replacement = formatter(group.content.trim(), match[0]);
    result = `${result.slice(0, match.index)}${replacement}${result.slice(group.endIndex)}`;
  }
  return result;
}

function findNumeratorBounds(str, slashIdx) {
  let i = slashIdx - 1;
  while (i >= 0 && str[i] === " ") i -= 1;
  if (i < 0) return null;

  if (str[i] === ")") {
    let depth = 0;
    let j = i;
    while (j >= 0) {
      if (str[j] === ")") depth += 1;
      else if (str[j] === "(") depth -= 1;
      if (depth === 0) break;
      j -= 1;
    }
    if (depth !== 0) return null;
    // Include preceding function/command name such as sin(x) or \sqrt(x)
    while (j > 0 && /[A-Za-z0-9_\\]/.test(str[j - 1])) j -= 1;
    return { start: j, end: i + 1, raw: str.slice(j, i + 1) };
  }

  let j = i;
  let braceDepth = 0;
  while (j >= 0) {
    const ch = str[j];
    if (ch === "}") braceDepth += 1;
    else if (ch === "{") {
      if (braceDepth > 0) braceDepth -= 1;
      else break;
    } else if (braceDepth === 0 && /[\s([+\-=<>≤≥,;:]/.test(ch)) {
      j += 1;
      break;
    }
    if (j === 0) break;
    j -= 1;
  }
  if (j < 0) j = 0;
  if (j > i) return null;
  return { start: j, end: i + 1, raw: str.slice(j, i + 1) };
}

function findDenominatorBounds(str, slashIdx) {
  let i = slashIdx + 1;
  while (i < str.length && str[i] === " ") i += 1;
  if (i >= str.length) return null;

  if (str[i] === "(") {
    const group = readBalancedGroup(str, i);
    if (!group) return null;
    return { start: i, end: group.endIndex, raw: str.slice(i, group.endIndex) };
  }

  let j = i;
  let braceDepth = 0;
  let parenDepth = 0;
  while (j < str.length) {
    const ch = str[j];
    if (ch === "{") braceDepth += 1;
    else if (ch === "}") {
      if (braceDepth > 0) braceDepth -= 1;
      else break;
    } else if (ch === "(") {
      parenDepth += 1;
    } else if (ch === ")") {
      if (parenDepth > 0) parenDepth -= 1;
      else break;
    } else if (braceDepth === 0 && parenDepth === 0 && /[\s+\-*/=<>≤≥,;:]/.test(ch)) {
      break;
    }
    j += 1;
  }
  if (j <= i) return null;
  return { start: i, end: j, raw: str.slice(i, j) };
}

function convertSlashesToFrac(input) {
  let result = input;
  let safety = 0;
  while (safety < 40) {
    safety += 1;
    let targetSlash = -1;
    for (let i = 0; i < result.length; i += 1) {
      if (result[i] === "/" && result[i - 1] !== "\\") {
        targetSlash = i;
        break;
      }
    }
    if (targetSlash === -1) break;
    const left = findNumeratorBounds(result, targetSlash);
    const right = findDenominatorBounds(result, targetSlash);
    if (!left || !right) break;
    const num = stripOuterParens(left.raw);
    const den = stripOuterParens(right.raw);
    result = `${result.slice(0, left.start)}\\frac{${num}}{${den}}${result.slice(right.end)}`;
  }
  return result;
}

/**
 * Converts casual math typing (e.g. `(x^2+1)/(x-2) >= 0`, `sqrt(x+1)`, `vec(AB)`,
 * `lim(x->0) sin(x)/x`, `oo`, `pi`, `<=`, `!=`, `<=>`, `=>`) to LaTeX.
 */
export function naturalMathToLatex(raw) {
  let text = String(raw || "").trim();
  if (!text) return "";

  // Strip accidental math delimiters if teacher pasted \( ... \) or $ ... $
  if (text.startsWith("\\(") && text.endsWith("\\)")) {
    text = text.slice(2, -2).trim();
  } else if (text.startsWith("$$") && text.endsWith("$$")) {
    text = text.slice(2, -2).trim();
  } else if (text.startsWith("$") && text.endsWith("$") && text.length > 2) {
    text = text.slice(1, -1).trim();
  }

  // Common Unicode symbols -> LaTeX commands
  text = text
    .replace(/√\s*\(([^()]+)\)/g, "\\sqrt{$1}")
    .replace(/√\s*([A-Za-z0-9]+)/g, "\\sqrt{$1}")
    .replace(/≤/g, " \\leq ")
    .replace(/≥/g, " \\geq ")
    .replace(/≠/g, " \\neq ")
    .replace(/±/g, " \\pm ")
    .replace(/×/g, " \\times ")
    .replace(/÷/g, " \\div ")
    .replace(/·/g, " \\cdot ")
    .replace(/∞/g, " \\infty ")
    .replace(/π/g, " \\pi ")
    .replace(/∈/g, " \\in ")
    .replace(/∉/g, " \\notin ")
    .replace(/⊂/g, " \\subset ")
    .replace(/∪/g, " \\cup ")
    .replace(/∩/g, " \\cap ")
    .replace(/∅/g, " \\emptyset ")
    .replace(/∀/g, " \\forall ")
    .replace(/∃/g, " \\exists ");

  // Comparison / arrows typed in ASCII
  text = text
    .replace(/<=>/g, " \\Leftrightarrow ")
    .replace(/=>/g, " \\Rightarrow ")
    .replace(/<=/g, " \\leq ")
    .replace(/>=/g, " \\geq ")
    .replace(/!=/g, " \\neq ")
    .replace(/\+-/g, " \\pm ")
    .replace(/->/g, " \\to ");

  // Friendly functions: sqrt(...), can(...), vec(...), abs(...), lim(...)
  text = replaceFunctionCall(text, "sqrt|can|canbac2", (inner) => `\\sqrt{${inner}}`);
  text = replaceFunctionCall(text, "cbrt|canbac3", (inner) => `\\sqrt[3]{${inner}}`);
  text = replaceFunctionCall(text, "vec|vecto", (inner) => `\\vec{${inner}}`);
  text = replaceFunctionCall(text, "abs", (inner) => `\\left|${inner}\\right|`);
  text = replaceFunctionCall(text, "lim", (inner) => `\\lim_{${inner}}`);

  // Standalone Greek / infinity keywords
  text = text
    .replace(/\boo\b/g, "\\infty")
    .replace(/\bpi\b/gi, "\\pi")
    .replace(/\balpha\b/gi, "\\alpha")
    .replace(/\bbeta\b/gi, "\\beta")
    .replace(/\bgamma\b/gi, "\\gamma")
    .replace(/\bdelta\b/gi, "\\Delta")
    .replace(/\btheta\b/gi, "\\theta")
    .replace(/\bsin\b/g, "\\sin")
    .replace(/\bcos\b/g, "\\cos")
    .replace(/\btan\b/g, "\\tan")
    .replace(/\blog\b/g, "\\log")
    .replace(/\bln\b/g, "\\ln")
    .replace(/(^|[^\\])\bint_/g, "$1\\int_")
    .replace(/(^|[^\\])\bsum_/g, "$1\\sum_");

  // Fix accidental double backslashes from above
  text = text.replace(/\\\\(?=(?:sin|cos|tan|log|ln|pi|alpha|beta|gamma|Delta|theta|lim|sqrt|int|sum|frac|vec|leq|geq|neq|pm|times|div|cdot|infty|to|Rightarrow|Leftrightarrow|in|notin|subset|cup|cap|emptyset|forall|exists)\b)/g, "\\");

  // Convert remaining division slashes like (x+1)/(x-2) or 1/2 -> \frac{...}{...}
  text = convertSlashesToFrac(text);

  // Wrap multi-character superscripts/subscripts like x^2n or x^(n+1) cleanly: x^(n+1) -> x^{n+1}
  text = text.replace(/\^\(([^()]+)\)/g, "^{$1}").replace(/_\(([^()]+)\)/g, "_{$1}");

  // Collapse excess whitespace cleanly
  return text.replace(/\s{2,}/g, " ").trim();
}

export function buildVisualTemplateLatex(templateId, fields = {}) {
  const f = (key) => naturalMathToLatex(fields[key] || "");
  switch (templateId) {
    case "fraction": {
      const num = f("numerator") || "a";
      const den = f("denominator") || "b";
      return `\\frac{${num}}{${den}}`;
    }
    case "root": {
      const deg = naturalMathToLatex(fields.degree || "");
      const body = f("radicand") || "x";
      return deg ? `\\sqrt[${deg}]{${body}}` : `\\sqrt{${body}}`;
    }
    case "integral": {
      const low = f("lower") || "a";
      const high = f("upper") || "b";
      const body = f("integrand") || "f(x)\\,dx";
      return `\\int_{${low}}^{${high}} ${body}`;
    }
    case "limit": {
      const sub = naturalMathToLatex(fields.approaches || "x -> 0");
      const body = f("expression") || "f(x)";
      return `\\lim_{${sub}} ${body}`;
    }
    case "system": {
      const rows = [f("row1") || "x + y = 2", f("row2") || "x - y = 0", f("row3")]
        .filter(Boolean)
        .join(" \\\\ ");
      return `\\begin{cases} ${rows} \\end{cases}`;
    }
    default:
      return "";
  }
}
