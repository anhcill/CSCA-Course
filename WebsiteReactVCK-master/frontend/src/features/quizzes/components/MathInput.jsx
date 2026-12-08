import { startTransition, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { FiDivide, FiEye, FiEyeOff, FiHash, FiRefreshCw } from 'react-icons/fi';
import RichMathText from '../../../components/common/RichMathText.jsx';
import {
  normalizeAdminMathInputText,
  normalizeLatexMath,
  normalizeMathText,
  repairMathFormatArtifacts,
} from '../math/normalizeMath.js';
import { buildVisualTemplateLatex, naturalMathToLatex } from '../math/naturalMathToLatex.js';
import './MathInput.css';

const PRESET_TEMPLATES = [
  { symbol: '∑', label: 'Tổng', formula: '\\sum_{i=1}^{n}' },
  { symbol: '∫', label: 'Tích phân', formula: '\\int_{a}^{b}' },
  { symbol: '√', label: 'Căn', formula: '\\sqrt{x}' },
  { symbol: 'x²', label: 'Mũ', formula: 'x^{2}' },
  { symbol: 'x/y', label: 'Phân số', formula: '\\frac{a}{b}' },
  { symbol: 'π', label: 'Pi', formula: '\\pi' },
  { symbol: 'θ', label: 'Theta', formula: '\\theta' },
  { symbol: '∞', label: 'Vô cực', formula: '\\infty' },
  { symbol: '≤', label: '≤', formula: '\\leq' },
  { symbol: '≥', label: '≥', formula: '\\geq' },
  { symbol: '±', label: '±', formula: '\\pm' },
  { symbol: '≠', label: '≠', formula: '\\neq' },
  { symbol: 'α', label: 'Alpha', formula: '\\alpha' },
  { symbol: 'β', label: 'Beta', formula: '\\beta' },
  { symbol: 'γ', label: 'Gamma', formula: '\\gamma' },
  { symbol: 'μ', label: 'Mu', formula: '\\mu' },
  { symbol: 'Δ', label: 'Delta', formula: '\\Delta' },
  { symbol: '∂', label: 'Partial', formula: '\\partial' },
  { symbol: '·', label: 'Nhân', formula: '\\cdot' },
  { symbol: '÷', label: 'Chia', formula: '\\div' },
];

const VISUAL_TEMPLATE_DEFS = [
  { id: 'fraction', label: 'Phân số' },
  { id: 'root', label: 'Căn thức' },
  { id: 'integral', label: 'Tích phân' },
  { id: 'limit', label: 'Giới hạn lim' },
  { id: 'system', label: 'Hệ PT' },
];

const DEFAULT_TEMPLATE_FIELDS = {
  numerator: '',
  denominator: '',
  degree: '',
  radicand: '',
  lower: '0',
  upper: '1',
  integrand: '',
  approaches: 'x -> 0',
  expression: '',
  row1: '',
  row2: '',
  row3: '',
};

function displayMath(latex) {
  return `\\(${latex}\\)`;
}

function shouldTreatAsMixedText(input) {
  const trimmed = input.trim();
  if (!/\s/.test(trimmed)) return false;
  if (/^\\(?:text|mathrm|operatorname)\s*\{/.test(trimmed)) return false;

  const withoutCommands = trimmed.replace(/\\[a-zA-Z]+/g, '');
  const words = withoutCommands.match(/[A-Za-z\u00C0-\u1EF9]{2,}/g) || [];
  return words.length >= 2;
}

function isMathToken(token) {
  return (
    /\\[a-zA-Z]+/.test(token) ||
    /[\^_{}=+\-*/<>\u2264\u2265]/.test(token) ||
    /^\d+(?:[.,]\d+)?$/.test(token) ||
    /^[a-zA-Z]$/.test(token)
  );
}

function wrapMixedMathFragments(input) {
  const parts = input.trim().split(/(\s+)/);
  const out = [];
  const mathBuffer = [];
  let pendingSpace = '';

  const flushMath = () => {
    if (!mathBuffer.length) return;
    out.push(displayMath(mathBuffer.join('').trim()));
    mathBuffer.length = 0;
  };

  for (const part of parts) {
    if (!part) continue;

    if (/^\s+$/.test(part)) {
      pendingSpace += part;
      continue;
    }

    if (isMathToken(part)) {
      if (mathBuffer.length) {
        mathBuffer.push(pendingSpace);
      } else {
        out.push(pendingSpace);
      }
      pendingSpace = '';
      mathBuffer.push(part);
      continue;
    }

    flushMath();
    out.push(pendingSpace, part);
    pendingSpace = '';
  }

  flushMath();
  out.push(pendingSpace);

  return out.join('');
}

function formatCustomMathInput(input) {
  const trimmed = normalizeLatexMath(input);
  if (!trimmed) return '';

  return shouldTreatAsMixedText(trimmed)
    ? wrapMixedMathFragments(trimmed)
    : displayMath(trimmed);
}

function renderMathDisplay(text) {
  if (!text) return '';
  text = normalizeMathText(text);

  function safeRender(latex) {
    try {
      return katex.renderToString(latex.trim(), { displayMode: false, throwOnError: false });
    } catch {
      return latex;
    }
  }

  const out = [];
  let i = 0;
  const len = text.length;

  while (i < len) {
    if (text[i] === '<') {
      const gt = text.indexOf('>', i);
      if (gt !== -1) {
        out.push(text.slice(i, gt + 1));
        i = gt + 1;
        continue;
      }
    }

    if (text.slice(i, i + 2) === '\\(') {
      const end = text.indexOf('\\)', i);
      if (end !== -1) {
        out.push(safeRender(text.slice(i + 2, end)));
        i = end + 2;
        continue;
      }
    }

    if (text.slice(i, i + 2) === '\\[') {
      const end = text.indexOf('\\]', i);
      if (end !== -1) {
        try {
          out.push(katex.renderToString(text.slice(i + 2, end).trim(), { displayMode: true, throwOnError: false }));
        } catch {
          out.push(text.slice(i, end + 2));
        }
        i = end + 2;
        continue;
      }
    }

    if (text[i] === '\\') {
      let j = i + 1;
      while (j < len && /[a-zA-Z]/.test(text[j])) j++;
      const cmd = text.slice(i, j);

      let args = '';
      while (j < len && /\s/.test(text[j])) j++;

      if (text[j] === '[') {
        let depth = 0, k = j;
        do { if (text[k] === '[') depth++; else if (text[k] === ']') depth--; k++; } while (k < len && depth > 0);
        args += text.slice(j, k); j = k;
        while (j < len && /\s/.test(text[j])) j++;
      }
      if (text[j] === '{') {
        let depth = 0, k = j;
        do { if (text[k] === '{') depth++; else if (text[k] === '}') depth--; k++; } while (k < len && depth > 0);
        args += text.slice(j, k); j = k;
        while (j < len && /\s/.test(text[j])) j++;
        if (text[j] === '{') {
          let depth2 = 0, k2 = j;
          do { if (text[k2] === '{') depth2++; else if (text[k2] === '}') depth2--; k2++; } while (k2 < len && depth2 > 0);
          args += text.slice(j, k2); j = k2;
        }
      }

      const full = cmd + args;
      if (full.length > 1) {
        out.push(safeRender(full));
        i = j;
        continue;
      }
    }

    if (/[a-zA-Z]/.test(text[i])) {
      let j = i;
      while (j < len && /[a-zA-Z]/.test(text[j])) j++;
      const base = text.slice(i, j);
      let k = j;

      if (text[k] === '^') {
        k++;
        let sup = '';
        if (text[k] === '{') {
          let depth = 0, k2 = k;
          do { if (text[k2] === '{') depth++; else if (text[k2] === '}') depth--; k2++; } while (k2 < len && depth > 0);
          sup = text.slice(k + 1, k2 - 1); k = k2;
        } else {
          let k2 = k;
          while (k2 < len && /[a-zA-Z0-9]/.test(text[k2])) k2++;
          sup = text.slice(k, k2); k = k2;
        }

        let sub = '';
        if (text[k] === '_') {
          k++;
          if (text[k] === '{') {
            let depth = 0, k2 = k;
            do { if (text[k2] === '{') depth++; else if (text[k2] === '}') depth--; k2++; } while (k2 < len && depth > 0);
            sub = text.slice(k + 1, k2 - 1); k = k2;
          } else {
            let k2 = k;
            while (k2 < len && /[a-zA-Z0-9]/.test(text[k2])) k2++;
            sub = text.slice(k, k2); k = k2;
          }
        }

        const latex = sub ? `${base}^{${sup}}_{${sub}}` : `${base}^{${sup}}`;
        out.push(safeRender(latex));
        i = k;
        continue;
      }

      if (text[k] === '_') {
        k++;
        let sub = '';
        if (text[k] === '{') {
          let depth = 0, k2 = k;
          do { if (text[k2] === '{') depth++; else if (text[k2] === '}') depth--; k2++; } while (k2 < len && depth > 0);
          sub = text.slice(k + 1, k2 - 1); k = k2;
        } else {
          let k2 = k;
          while (k2 < len && /[a-zA-Z0-9]/.test(text[k2])) k2++;
          sub = text.slice(k, k2); k = k2;
        }
        out.push(safeRender(`${base}_{${sub}}`));
        i = k;
        continue;
      }

      out.push(base);
      i = j;
      continue;
    }

    const sym = {
      '√': '\\sqrt{}', '∑': '\\sum', '∏': '\\prod', '∫': '\\int',
      '≤': '\\leq', '≥': '\\geq', '≠': '\\neq', '→': '\\to',
      '⇒': '\\Rightarrow', '∈': '\\in', '∉': '\\notin', '⊂': '\\subset',
      '⊃': '\\supset', '∀': '\\forall', '∃': '\\exists',
      '∂': '\\partial', 'Δ': '\\Delta', '±': '\\pm', '×': '\\times',
      '÷': '\\div', '·': '\\cdot', '⋯': '\\cdots', '…': '\\ldots',
      'α': '\\alpha', 'β': '\\beta', 'γ': '\\gamma', 'δ': '\\delta',
      'θ': '\\theta', 'π': '\\pi', 'λ': '\\lambda', 'μ': '\\mu',
      'σ': '\\sigma', 'ω': '\\omega', '∞': '\\infty',
    };
    if (text[i] in sym) {
      out.push(safeRender(sym[text[i]]));
      i++;
      continue;
    }

    out.push(text[i]);
    i++;
  }

  return out.join('');
}

export default function MathInput({
  value = '',
  onChange,
  placeholder = 'Nhập nội dung / công thức...',
  label,
  cnLabel,
  cnValue = '',
  onCnChange,
  cnPlaceholder,
  enLabel,
  enValue = '',
  onEnChange,
  enPlaceholder,
  defaultTab = 'vi',
  showInlinePreview = true,
  commitDelayMs = 0,
  rows = 3,
  compact = false,
}) {
  const [showMath, setShowMath] = useState(false);
  const [mathBuilderTab, setMathBuilderTab] = useState('visual'); // 'visual' | 'natural' | 'latex'
  const [visualTemplate, setVisualTemplate] = useState('fraction');
  const [templateFields, setTemplateFields] = useState(DEFAULT_TEMPLATE_FIELDS);
  const [naturalInput, setNaturalInput] = useState('');
  const [mathInput, setMathInput] = useState('');
  const [previewHtml, setPreviewHtml] = useState('');
  const [tab, setTab] = useState(defaultTab);
  const [showPreview, setShowPreview] = useState(true);
  const [draftValue, setDraftValue] = useState(value || '');
  const [draftCnValue, setDraftCnValue] = useState(cnValue || '');
  const [draftEnValue, setDraftEnValue] = useState(enValue || '');

  const mainTextareaRef = useRef(null);
  const selectionRef = useRef({ start: null, end: null });
  const mathRef = useRef(null);
  const commitTimerRef = useRef(null);
  const latestDraftRef = useRef({ vi: value || '', cn: cnValue || '', en: enValue || '' });
  const lastCommittedRef = useRef({ vi: value || '', cn: cnValue || '', en: enValue || '' });
  const dirtyDraftRef = useRef({ vi: false, cn: false, en: false });
  const onChangeRef = useRef(onChange);
  const onCnChangeRef = useRef(onCnChange);
  const onEnChangeRef = useRef(onEnChange);

  const currentValue = tab === 'vi' ? draftValue : tab === 'cn' ? draftCnValue : draftEnValue;
  const deferredCurrentValue = useDeferredValue(currentValue);
  const deferredMathInput = useDeferredValue(mathInput);
  const deferredNaturalInput = useDeferredValue(naturalInput);
  const currentRepairCandidate = useMemo(
    () => repairMathFormatArtifacts(currentValue),
    [currentValue],
  );
  const repairedPreviewValue = useMemo(
    () => repairMathFormatArtifacts(deferredCurrentValue),
    [deferredCurrentValue],
  );
  const canRepairCurrentValue = Boolean(currentValue && currentRepairCandidate !== currentValue);

  const naturalConvertedLatex = useMemo(
    () => naturalMathToLatex(deferredNaturalInput),
    [deferredNaturalInput],
  );
  const visualConvertedLatex = useMemo(
    () => buildVisualTemplateLatex(visualTemplate, templateFields),
    [templateFields, visualTemplate],
  );

  useEffect(() => {
    onChangeRef.current = onChange;
    onCnChangeRef.current = onCnChange;
    onEnChangeRef.current = onEnChange;
  }, [onChange, onCnChange, onEnChange]);

  useEffect(() => {
    const nextValue = value || '';
    lastCommittedRef.current.vi = nextValue;
    if (!dirtyDraftRef.current.vi || latestDraftRef.current.vi === nextValue) {
      dirtyDraftRef.current.vi = false;
      latestDraftRef.current.vi = nextValue;
      setDraftValue(nextValue);
    }
  }, [value]);

  useEffect(() => {
    const nextValue = cnValue || '';
    lastCommittedRef.current.cn = nextValue;
    if (!dirtyDraftRef.current.cn || latestDraftRef.current.cn === nextValue) {
      dirtyDraftRef.current.cn = false;
      latestDraftRef.current.cn = nextValue;
      setDraftCnValue(nextValue);
    }
  }, [cnValue]);

  useEffect(() => {
    const nextValue = enValue || '';
    lastCommittedRef.current.en = nextValue;
    if (!dirtyDraftRef.current.en || latestDraftRef.current.en === nextValue) {
      dirtyDraftRef.current.en = false;
      latestDraftRef.current.en = nextValue;
      setDraftEnValue(nextValue);
    }
  }, [enValue]);

  const clearCommitTimer = () => {
    if (commitTimerRef.current) {
      clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
  };

  const commitDraftValue = (targetTab, nextValue = latestDraftRef.current[targetTab]) => {
    if (lastCommittedRef.current[targetTab] === nextValue) {
      dirtyDraftRef.current[targetTab] = false;
      return;
    }
    lastCommittedRef.current[targetTab] = nextValue;
    dirtyDraftRef.current[targetTab] = false;
    if (targetTab === 'vi') {
      onChangeRef.current?.(nextValue);
    } else if (targetTab === 'cn') {
      onCnChangeRef.current?.(nextValue);
    } else {
      onEnChangeRef.current?.(nextValue);
    }
  };

  const scheduleCommit = (targetTab, nextValue) => {
    latestDraftRef.current[targetTab] = nextValue;
    dirtyDraftRef.current[targetTab] = true;
    clearCommitTimer();
    if (commitDelayMs <= 0) {
      commitDraftValue(targetTab, nextValue);
      return;
    }
    commitTimerRef.current = setTimeout(() => {
      commitDraftValue(targetTab, nextValue);
      commitTimerRef.current = null;
    }, commitDelayMs);
  };

  const flushCurrentDraft = () => {
    clearCommitTimer();
    commitDraftValue(tab);
  };

  useEffect(() => {
    return () => {
      clearCommitTimer();
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const latestDraft = latestDraftRef.current;
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const lastCommitted = lastCommittedRef.current;
      if (lastCommitted.vi !== latestDraft.vi) {
        onChangeRef.current?.(latestDraft.vi);
      }
      if (lastCommitted.cn !== latestDraft.cn) {
        onCnChangeRef.current?.(latestDraft.cn);
      }
      if (lastCommitted.en !== latestDraft.en) {
        onEnChangeRef.current?.(latestDraft.en);
      }
    };
  }, []);

  useEffect(() => {
    if (cnLabel && defaultTab === 'cn') {
      setTab('cn');
    } else if (enLabel && defaultTab === 'en') {
      setTab('en');
    }
  }, [cnLabel, cnValue, enLabel, enValue, defaultTab]);

  useEffect(() => {
    if (showMath && mathBuilderTab === 'latex' && mathRef.current) {
      mathRef.current.focus();
    }
  }, [mathBuilderTab, showMath]);

  useEffect(() => {
    if (!showMath) {
      setPreviewHtml('');
      return undefined;
    }

    const activeSource =
      mathBuilderTab === 'visual'
        ? visualConvertedLatex
        : mathBuilderTab === 'natural'
        ? naturalConvertedLatex
        : formatCustomMathInput(deferredMathInput);

    if (!activeSource || !activeSource.trim()) {
      setPreviewHtml('');
      return undefined;
    }

    const previewTimer = window.setTimeout(() => {
      const wrapped = activeSource.startsWith('\\(') ? activeSource : displayMath(activeSource);
      setPreviewHtml(renderMathDisplay(wrapped));
    }, 60);

    return () => window.clearTimeout(previewTimer);
  }, [deferredMathInput, mathBuilderTab, naturalConvertedLatex, showMath, visualConvertedLatex]);

  const handleCurrentValueChange = (nextValue) => {
    if (tab === 'vi') {
      setDraftValue(nextValue);
    } else if (tab === 'cn') {
      setDraftCnValue(nextValue);
    } else {
      setDraftEnValue(nextValue);
    }
    scheduleCommit(tab, nextValue);
  };

  const trackSelection = () => {
    const el = mainTextareaRef.current;
    if (!el) return;
    selectionRef.current = { start: el.selectionStart, end: el.selectionEnd };
  };

  const insertWrappedAtCursor = (wrappedText) => {
    const start = selectionRef.current.start ?? currentValue.length;
    const end = selectionRef.current.end ?? start;
    const before = currentValue.slice(0, start);
    const after = currentValue.slice(end);
    const needLeadSpace = before.length > 0 && !/\s$/.test(before);
    const needTrailSpace = after.length > 0 && !/^\s/.test(after);
    const snippet = `${needLeadSpace ? ' ' : ''}${wrappedText}${needTrailSpace ? ' ' : ''}`;
    const nextValue = `${before}${snippet}${after}`;
    const nextCaret = before.length + snippet.length;
    handleCurrentValueChange(nextValue);
    selectionRef.current = { start: nextCaret, end: nextCaret };
    window.requestAnimationFrame(() => {
      const el = mainTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const handleInsertPreset = (formula) => {
    insertWrappedAtCursor(displayMath(formula));
  };

  const handleInsertBuilderOutput = () => {
    if (mathBuilderTab === 'visual') {
      if (!visualConvertedLatex) return;
      insertWrappedAtCursor(displayMath(visualConvertedLatex));
      setTemplateFields(DEFAULT_TEMPLATE_FIELDS);
      setShowMath(false);
      return;
    }
    if (mathBuilderTab === 'natural') {
      if (!naturalConvertedLatex) return;
      insertWrappedAtCursor(displayMath(naturalConvertedLatex));
      setNaturalInput('');
      setShowMath(false);
      return;
    }
    if (!mathInput.trim()) return;
    insertWrappedAtCursor(formatCustomMathInput(mathInput));
    startTransition(() => {
      setMathInput('');
      setPreviewHtml('');
      setShowMath(false);
    });
  };

  const handleRepairFormat = () => {
    const repairedValue = normalizeAdminMathInputText(currentValue);
    if (!repairedValue || repairedValue === currentValue) return;
    handleCurrentValueChange(repairedValue);
  };

  const hasCurrentLabel = Boolean(label || (tab === 'cn' && cnLabel) || (tab === 'en' && enLabel));

  return (
    <div
      className="space-y-2"
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          flushCurrentDraft();
        }
      }}
    >
      {/* Header row with label & visible Formula Builder toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {hasCurrentLabel ? (
          <label className="block text-xs font-semibold text-gray-700 dark:text-gray-200">
            {tab === 'cn' && cnLabel ? cnLabel : tab === 'en' && enLabel ? enLabel : label}
          </label>
        ) : (
          <span className="text-[11px] font-medium text-slate-400">
            Hỗ trợ gõ thường (x^2, &lt;=) hoặc chèn công thức trực quan
          </span>
        )}

        <button
          type="button"
          onClick={() => setShowMath((isOpen) => !isOpen)}
          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
            showMath
              ? 'bg-purple-600 text-white shadow-xs'
              : 'border border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950/60 dark:text-purple-200'
          }`}
          aria-expanded={showMath}
        >
          <FiDivide size={12} />
          <span>{showMath ? 'Đóng bảng công thức' : 'Công thức toán'}</span>
        </button>
      </div>

      {(cnLabel || enLabel) && (
        <div className="flex gap-2 mb-1">
          <button
            type="button"
            onClick={() => {
              flushCurrentDraft();
              setTab('vi');
            }}
            className={`text-xs px-3 py-1 rounded-full font-medium transition-colors ${
              tab === 'vi'
                ? 'bg-blue-600 text-white'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300'
            }`}
          >
            🇻🇳 Tiếng Việt
          </button>
          <button
            type="button"
            onClick={() => {
              flushCurrentDraft();
              setTab('cn');
            }}
            className={`text-xs px-3 py-1 rounded-full font-medium transition-colors ${
              tab === 'cn'
                ? 'bg-red-600 text-white'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300'
            }`}
          >
            🇨🇳 中文
          </button>
          {enLabel && (
            <button
              type="button"
              onClick={() => {
                flushCurrentDraft();
                setTab('en');
              }}
              className={`text-xs px-3 py-1 rounded-full font-medium transition-colors ${
                tab === 'en'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300'
              }`}
            >
              English
            </button>
          )}
        </div>
      )}

      <div>
        <textarea
          ref={mainTextareaRef}
          value={currentValue}
          onChange={(e) => {
            trackSelection();
            handleCurrentValueChange(e.target.value);
          }}
          onClick={trackSelection}
          onKeyUp={trackSelection}
          onSelect={trackSelection}
          placeholder={tab === 'cn' ? (cnPlaceholder || placeholder) : tab === 'en' ? (enPlaceholder || placeholder) : placeholder}
          rows={rows}
          className={`w-full px-3 py-2 border border-gray-300 dark:border-gray-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-lg leading-relaxed resize-y focus:ring-2 focus:ring-blue-500 focus:outline-none ${
            compact ? 'text-sm' : 'text-base'
          }`}
        />
      </div>

      {canRepairCurrentValue && (
        <button
          type="button"
          onClick={handleRepairFormat}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900/40 dark:bg-amber-950/40 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-300 transition-colors hover:bg-amber-100"
          title="Tự sửa lỗi format OCR/PDF như $$, khoảng tập hợp"
        >
          <FiRefreshCw size={12} />
          Tự sửa format OCR
        </button>
      )}

      {showMath && (
        <div className="border border-purple-200 dark:border-purple-800 rounded-2xl bg-purple-50/70 dark:bg-purple-950/30 p-3.5 space-y-3">
          {/* 3 Formula Builder Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-white/90 p-1 shadow-2xs dark:bg-slate-900">
              {[
                { id: 'visual', label: 'Điền ô trực quan' },
                { id: 'natural', label: 'Gõ kiểu phổ thông' },
                { id: 'latex', label: 'Ký hiệu & LaTeX' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMathBuilderTab(t.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                    mathBuilderTab === t.id
                      ? 'bg-purple-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <span className="text-[10px] font-medium text-purple-700 dark:text-purple-300">
              Không cần thuộc cú pháp LaTeX
            </span>
          </div>

          {mathBuilderTab === 'visual' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {VISUAL_TEMPLATE_DEFS.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setVisualTemplate(tpl.id)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                      visualTemplate === tpl.id
                        ? 'bg-purple-600 text-white'
                        : 'border border-purple-200 bg-white text-purple-800 hover:bg-purple-100 dark:border-purple-800 dark:bg-slate-900 dark:text-purple-200'
                    }`}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>

              {visualTemplate === 'fraction' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={templateFields.numerator}
                    onChange={(e) => setTemplateFields((p) => ({ ...p, numerator: e.target.value }))}
                    placeholder="Tử số (VD: x^2 + 1)"
                    className="rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-xs dark:border-purple-800 dark:bg-slate-900 dark:text-white"
                  />
                  <input
                    value={templateFields.denominator}
                    onChange={(e) => setTemplateFields((p) => ({ ...p, denominator: e.target.value }))}
                    placeholder="Mẫu số (VD: x - 2)"
                    className="rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-xs dark:border-purple-800 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              )}

              {visualTemplate === 'root' && (
                <div className="grid grid-cols-1 sm:grid-cols-[120px_minmax(0,1fr)] gap-2">
                  <input
                    value={templateFields.degree}
                    onChange={(e) => setTemplateFields((p) => ({ ...p, degree: e.target.value }))}
                    placeholder="Bậc (trống = căn 2)"
                    className="rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-xs dark:border-purple-800 dark:bg-slate-900 dark:text-white"
                  />
                  <input
                    value={templateFields.radicand}
                    onChange={(e) => setTemplateFields((p) => ({ ...p, radicand: e.target.value }))}
                    placeholder="Biểu thức trong căn (VD: x^2 + 4)"
                    className="rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-xs dark:border-purple-800 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              )}

              {visualTemplate === 'integral' && (
                <div className="grid grid-cols-2 sm:grid-cols-[90px_90px_minmax(0,1fr)] gap-2">
                  <input
                    value={templateFields.lower}
                    onChange={(e) => setTemplateFields((p) => ({ ...p, lower: e.target.value }))}
                    placeholder="Cận dưới"
                    className="rounded-lg border border-purple-200 bg-white px-2.5 py-1.5 text-xs dark:border-purple-800 dark:bg-slate-900 dark:text-white"
                  />
                  <input
                    value={templateFields.upper}
                    onChange={(e) => setTemplateFields((p) => ({ ...p, upper: e.target.value }))}
                    placeholder="Cận trên (VD: pi/2)"
                    className="rounded-lg border border-purple-200 bg-white px-2.5 py-1.5 text-xs dark:border-purple-800 dark:bg-slate-900 dark:text-white"
                  />
                  <input
                    value={templateFields.integrand}
                    onChange={(e) => setTemplateFields((p) => ({ ...p, integrand: e.target.value }))}
                    placeholder="Hàm số (VD: sin(x) dx)"
                    className="col-span-2 sm:col-span-1 rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-xs dark:border-purple-800 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              )}

              {visualTemplate === 'limit' && (
                <div className="grid grid-cols-1 sm:grid-cols-[150px_minmax(0,1fr)] gap-2">
                  <input
                    value={templateFields.approaches}
                    onChange={(e) => setTemplateFields((p) => ({ ...p, approaches: e.target.value }))}
                    placeholder="VD: x -> +oo"
                    className="rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-xs dark:border-purple-800 dark:bg-slate-900 dark:text-white"
                  />
                  <input
                    value={templateFields.expression}
                    onChange={(e) => setTemplateFields((p) => ({ ...p, expression: e.target.value }))}
                    placeholder="Biểu thức (VD: (x^2 - 1)/(x - 1))"
                    className="rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-xs dark:border-purple-800 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              )}

              {visualTemplate === 'system' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={templateFields.row1}
                    onChange={(e) => setTemplateFields((p) => ({ ...p, row1: e.target.value }))}
                    placeholder="Phương trình 1 (VD: 2x + y = 5)"
                    className="rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-xs dark:border-purple-800 dark:bg-slate-900 dark:text-white"
                  />
                  <input
                    value={templateFields.row2}
                    onChange={(e) => setTemplateFields((p) => ({ ...p, row2: e.target.value }))}
                    placeholder="Phương trình 2 (VD: x - y = 1)"
                    className="rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-xs dark:border-purple-800 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleInsertBuilderOutput}
                  disabled={!visualConvertedLatex}
                  className="rounded-xl bg-purple-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-purple-700 disabled:opacity-50"
                >
                  Chèn vào vị trí con trỏ
                </button>
              </div>
            </div>
          )}

          {mathBuilderTab === 'natural' && (
            <div className="space-y-2.5">
              <p className="text-[11px] text-purple-800 dark:text-purple-200">
                Gõ như máy tính bỏ túi: <b>(x^2 + 1)/(x - 2) &gt;= 0</b>, <b>sqrt(x+1)</b>, <b>vec(AB)</b>, <b>pi/3</b>, <b>oo</b>, <b>!=</b>, <b>&lt;=&gt;</b>
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={naturalInput}
                  onChange={(e) => setNaturalInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleInsertBuilderOutput();
                    }
                  }}
                  placeholder="VD: (x^2 + 1)/(x - 2) >= 0 hoặc sqrt(x + 1)"
                  className="flex-1 rounded-xl border border-purple-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:ring-2 focus:ring-purple-500 dark:border-purple-700 dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleInsertBuilderOutput}
                  disabled={!naturalConvertedLatex}
                  className="rounded-xl bg-purple-600 px-4 py-2 text-xs font-bold text-white hover:bg-purple-700 disabled:opacity-50"
                >
                  Chèn công thức
                </button>
              </div>
            </div>
          )}

          {mathBuilderTab === 'latex' && (
            <div className="space-y-3">
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-1">
                {PRESET_TEMPLATES.map((t) => (
                  <button
                    key={t.label}
                    type="button"
                    onClick={() => handleInsertPreset(t.formula)}
                    className="flex flex-col items-center justify-center p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 hover:border-purple-400 hover:bg-purple-100 dark:hover:bg-purple-900/40 transition-colors"
                    title={`${t.label}: ${t.formula}`}
                  >
                    <span className="text-base leading-none font-semibold text-purple-800 dark:text-purple-200">
                      {t.symbol}
                    </span>
                  </button>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-start">
                <textarea
                  ref={mathRef}
                  value={mathInput}
                  onChange={(e) => setMathInput(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      handleInsertBuilderOutput();
                    }
                  }}
                  rows={2}
                  placeholder="Nhập mã LaTeX, VD: \sqrt{2} hoặc \frac{a}{b}"
                  className="flex-1 px-3 py-2 border border-purple-300 dark:border-purple-700 rounded-lg text-xs font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 resize-y focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
                <button
                  type="button"
                  onClick={handleInsertBuilderOutput}
                  disabled={!mathInput.trim()}
                  className="px-4 py-2 bg-purple-600 text-white rounded-lg text-xs font-bold hover:bg-purple-700 disabled:opacity-50"
                >
                  Chèn
                </button>
              </div>
            </div>
          )}

          {previewHtml && (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-purple-200/80 dark:border-slate-700 p-2.5">
              <div className="flex items-center gap-1.5 mb-1">
                <FiHash size={11} className="text-purple-500" />
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Xem trước công thức sẽ chèn:</span>
              </div>
              <div className="math-preview text-sm" dangerouslySetInnerHTML={{ __html: previewHtml }} />
            </div>
          )}
        </div>
      )}

      {showInlinePreview && currentValue && !showPreview && (
        <button
          type="button"
          onClick={() => setShowPreview(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-gray-600 dark:text-gray-300 transition-colors hover:bg-gray-50"
        >
          <FiEye size={12} />
          Hiện xem trước
        </button>
      )}

      {showInlinePreview && currentValue && showPreview && (
        <div className="bg-gray-50 dark:bg-slate-900/60 rounded-lg border border-gray-200 dark:border-slate-700 p-2.5">
          <div className="text-[11px] text-gray-500 dark:text-gray-400 mb-1 flex justify-between items-center">
            <span>Hiển thị cho học viên:</span>
            <button
              type="button"
              onClick={() => setShowPreview(false)}
              className="inline-flex items-center gap-1 rounded border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-50"
            >
              <FiEyeOff size={11} />
              Ẩn
            </button>
          </div>
          <RichMathText value={repairedPreviewValue} className="text-sm leading-relaxed text-gray-800 dark:text-gray-200" />
        </div>
      )}
    </div>
  );
}
