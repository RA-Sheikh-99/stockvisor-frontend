import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Info, RefreshCw, Sparkles } from 'lucide-react';
import api from '../services/api';

const NARRATIVE_NUMBER_RE = /([+-]?\$[+-]?[\d,]+(?:\.\d+)?|[+-]?[\d,]+(?:\.\d+)?%|\b\d+(?:\.\d+)?\s+out of 100\b|\b\d+\/100\b)/g;

const NARRATIVE_SECTION_TITLES = [
  'what your diversification score means',
  'what is driving your returns',
  'what to keep an eye on',
  'what to research next',
];

function NarrativeNumber({ value }) {
  const color = value.includes('-')
    ? 'text-rose-600 dark:text-rose-300'
    : value.includes('+')
      ? 'text-[#1f8f66] dark:text-[#4cc99b]'
      : 'text-sky-700 dark:text-sky-300';
  return <span className={`font-semibold tabular-nums ${color}`}>{value}</span>;
}

function NarrativeText({ text }) {
  const chunks = String(text).split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {chunks.map((chunk, ci) => {
        const bold = chunk.length > 4 && chunk.startsWith('**') && chunk.endsWith('**');
        const inner = bold ? chunk.slice(2, -2) : chunk;
        const parts = inner.split(NARRATIVE_NUMBER_RE);
        return (
          <span key={ci} className={bold ? 'font-semibold text-slate-900 dark:text-white' : undefined}>
            {parts.map((part, pi) =>
              pi % 2 === 1 ? <NarrativeNumber key={pi} value={part} /> : part
            )}
          </span>
        );
      })}
    </>
  );
}

function isSectionTitle(line) {
  const denumbered = line.trim().replace(/^#{1,4}\s*/, '').replace(/^\d+[.)]\s+/, '');
  return NARRATIVE_SECTION_TITLES.includes(denumbered.toLowerCase());
}

function splitNarrative(narrative) {
  const lines = String(narrative).split(/\n+/).map((l) => l.trim()).filter(Boolean);
  // Drop a lone number line (e.g. "1") that precedes a section title — the
  // heading badge already shows the number.
  return lines.filter((line, i) => !( /^\d{1,2}$/.test(line) && isSectionTitle(lines[i + 1] || '')));
}

function NarrativeBlock({ line }) {
  const trimmed = line.trim();
  const denumbered = trimmed.replace(/^#{1,4}\s*/, '').replace(/^\d+[.)]\s+/, '');
  const titleIndex = NARRATIVE_SECTION_TITLES.indexOf(denumbered.toLowerCase());
  if (titleIndex !== -1) {
    const number = titleIndex + 1;
    return (
      <h4 className="flex items-center gap-2 text-sm font-bold tracking-tight text-slate-900 dark:text-white">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2ebd85]/15 text-[11px] font-bold text-[#1f8f66] dark:text-[#4cc99b]">
          {number}
        </span>
        <NarrativeText text={denumbered} />
      </h4>
    );
  }
  if (/^not financial advice\.?$/i.test(trimmed)) {
    return (
      <p className="border-t border-slate-200 dark:border-gray-700 pt-2 text-xs italic text-slate-400 dark:text-gray-500">
        Not financial advice.
      </p>
    );
  }
  return (
    <p>
      <NarrativeText text={trimmed} />
    </p>
  );
}

export default function InsightsNarrative({ refreshSignal = 0, onOpenTutorial }) {
  const [open, setOpen] = useState(true);
  const [narrative, setNarrative] = useState(null);
  const [narrativeLoading, setNarrativeLoading] = useState(false);
  const [narrativeError, setNarrativeError] = useState(null);

  useEffect(() => {
    setNarrative(null);
    setNarrativeError(null);
    setOpen(true);
  }, [refreshSignal]);

  const fetchNarrative = useCallback(async () => {
    setNarrativeLoading(true);
    setNarrativeError(null);
    try {
      const { data: payload } = await api.get('/portfolio/insights/narrative');
      setNarrative(payload.narrative);
      setOpen(true);
    } catch {
      setNarrativeError('Could not generate the AI summary. Please try again.');
      setOpen(true);
    } finally {
      setNarrativeLoading(false);
    }
  }, []);

  return (
    <section
      aria-label="AI portfolio summary"
      className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-[#2ebd85] px-4 py-3"
    >
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className="flex items-center gap-2 text-left"
        >
          <Sparkles className="w-4 h-4 text-[#2ebd85]" />
          <span className="text-sm font-bold text-slate-900 dark:text-white">AI summary</span>
          <ChevronDown
            className={`w-4 h-4 text-slate-500 dark:text-gray-400 transition-transform duration-300 ${open ? 'rotate-180' : ''}`}
          />
        </button>
        <div className="flex items-center gap-1">
          {onOpenTutorial && (
            <button
              type="button"
              onClick={onOpenTutorial}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition-colors hover:border-[#2ebd85] hover:text-[#2ebd85] dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:border-[#2ebd85] dark:hover:text-[#4cc99b]"
              title="Open tutorial for AI summary"
              aria-label="Open tutorial for AI summary"
            >
              <Info className="h-3.5 w-3.5" />
            </button>
          )}
          {(narrative || narrativeError) && !narrativeLoading && (
            <button
              type="button"
              onClick={fetchNarrative}
              className="p-2 text-slate-500 dark:text-gray-400 hover:text-[#2ebd85] transition-colors"
              title="Regenerate summary"
              aria-label="Regenerate summary"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div
        className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
      >
        <div className="overflow-hidden min-h-0">
          <div className="pt-3">
            {narrativeLoading && (
              <div className="space-y-1.5 animate-pulse" aria-label="Generating summary">
                <div className="h-3 bg-slate-200 dark:bg-gray-600 rounded w-full" />
                <div className="h-3 bg-slate-200 dark:bg-gray-600 rounded w-5/6" />
                <div className="h-3 bg-slate-200 dark:bg-gray-600 rounded w-2/3" />
              </div>
            )}
            {narrativeError && !narrativeLoading && (
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-rose-600 dark:text-rose-300">{narrativeError}</p>
                <button onClick={fetchNarrative} className="text-xs font-semibold text-[#2ebd85] hover:underline shrink-0">
                  Retry
                </button>
              </div>
            )}
            {narrative && !narrativeLoading && (
              <div className="space-y-2 text-sm leading-6 tracking-[-0.01em] text-slate-600 dark:text-gray-300">
                {splitNarrative(narrative).map((line, i) => (
                  <NarrativeBlock key={i} line={line} />
                ))}
              </div>
            )}
            {!narrative && !narrativeLoading && !narrativeError && (
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs text-slate-500 dark:text-gray-400">
                  Get a plain-language take on your insights, generated on demand.
                </p>
                <button
                  type="button"
                  onClick={fetchNarrative}
                  className="px-3 py-1.5 rounded-lg bg-[#2ebd85] hover:bg-[#26a070] text-white text-xs font-semibold transition-colors"
                >
                  Generate summary
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
