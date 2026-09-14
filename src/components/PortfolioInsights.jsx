import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Info, RefreshCw, ShieldCheck, Sparkles, Trophy } from 'lucide-react';
import api from '../services/api';

const LEVEL_STYLES = {
  ok: 'bg-[#edfaf4] text-[#2ebd85] dark:bg-[#114832]/30 dark:text-[#4cc99b]',
  warn: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300',
  high: 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300',
};

const LEVEL_LABEL = { ok: 'Balanced', warn: 'Concentrated', high: 'High risk' };

// Diversification bands for the 0–100 score: a single holding scores 0,
// two equal positions score 50, and the score approaches 100 as holdings
// spread evenly across more positions.
function diversificationBand(score) {
  if (score >= 70) return { label: 'Diversified', level: 'ok' };
  if (score >= 40) return { label: 'Moderate', level: 'warn' };
  return { label: 'Concentrated', level: 'high' };
}

function fmtMoney(value) {
  const num = Number(value) || 0;
  const sign = num < 0 ? '-' : num > 0 ? '+' : '';
  return `${sign}$${Math.abs(num).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const NARRATIVE_NUMBER_RE = /([+-]?\$[+-]?[\d,]+(?:\.\d+)?|[+-]?[\d,]+(?:\.\d+)?%|\b\d+(?:\.\d+)?\s+out of 100\b|\b\d+\/100\b)/g;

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

const NARRATIVE_SECTION_TITLES = [
  'what your diversification score means',
  'what is driving your returns',
  'what to keep an eye on',
];

function NarrativeBlock({ line }) {
  const trimmed = line.trim();
  const denumbered = trimmed.replace(/^#{1,4}\s*/, '').replace(/^\d+[.)]\s+/, '');
  const titleIndex = NARRATIVE_SECTION_TITLES.indexOf(denumbered.toLowerCase());
  if (titleIndex !== -1) {
    const number = titleIndex + 1;
    return (
      <h4 className="flex items-center gap-2 text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">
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

function RiskTile({ label, value, sub, level }) {
  return (
    <div className="rounded-lg bg-slate-50 dark:bg-gray-700/50 border border-slate-200 dark:border-gray-700 px-4 py-3">
      <p className="text-xs text-slate-500 dark:text-gray-400 mb-1">{label}</p>
      <div className="flex items-center gap-2 flex-wrap">
        <p className="text-lg font-bold text-slate-900 dark:text-white">{value}</p>
        {level && (
          <span className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${LEVEL_STYLES[level]}`}>
            {LEVEL_LABEL[level]}
          </span>
        )}
      </div>
      {sub && <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">{sub}</p>}
    </div>
  );
}

export default function PortfolioInsights({ refreshSignal = 0, onOpenTutorial }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [narrative, setNarrative] = useState(null);
  const [narrativeLoading, setNarrativeLoading] = useState(false);
  const [narrativeError, setNarrativeError] = useState(null);

  const fetchInsights = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: payload } = await api.get('/portfolio/insights');
      setData(payload);
    } catch {
      setError('Could not load insights. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInsights();
  }, [fetchInsights, refreshSignal]);

  useEffect(() => {
    setNarrative(null);
    setNarrativeError(null);
  }, [refreshSignal]);

  const fetchNarrative = useCallback(async () => {
    setNarrativeLoading(true);
    setNarrativeError(null);
    try {
      const { data: payload } = await api.get('/portfolio/insights/narrative');
      setNarrative(payload.narrative);
    } catch {
      setNarrativeError('Could not generate the AI summary. Please try again.');
    } finally {
      setNarrativeLoading(false);
    }
  }, []);

  return (
    <section
      aria-label="Portfolio insights"
      className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-[#2ebd85] p-5"
    >
      <div className="flex items-center justify-between mb-1">
        <div>
          <h3 className="flex items-center gap-1.5 text-lg font-bold text-slate-900 dark:text-white">
            Portfolio Insights
            {onOpenTutorial && (
              <button
                type="button"
                onClick={onOpenTutorial}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition-colors hover:border-[#2ebd85] hover:text-[#2ebd85] dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:border-[#2ebd85] dark:hover:text-[#4cc99b]"
                title="Open tutorial for portfolio insights"
                aria-label="Open tutorial for portfolio insights"
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            )}
          </h3>
          <p className="text-xs text-slate-500 dark:text-gray-400">
            Risk and performance drivers, computed from your current holdings
          </p>
        </div>
        <button
          type="button"
          onClick={fetchInsights}
          disabled={loading}
          className="p-2 text-slate-500 dark:text-gray-400 hover:text-[#2ebd85] transition-colors"
          title="Refresh insights"
          aria-label="Refresh insights"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {loading && !data && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 mt-3" aria-label="Loading insights">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-lg bg-slate-100 dark:bg-gray-700/50 px-4 py-3 animate-pulse">
              <div className="h-3 w-24 bg-slate-200 dark:bg-gray-600 rounded mb-2" />
              <div className="h-5 w-16 bg-slate-200 dark:bg-gray-600 rounded" />
            </div>
          ))}
        </div>
      )}

      {error && !data && (
        <div className="mt-3 flex items-center justify-between rounded-lg bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 px-4 py-3">
          <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>
          <button onClick={fetchInsights} className="text-sm font-semibold text-[#2ebd85] hover:underline">
            Retry
          </button>
        </div>
      )}

      {data?.empty && (
        <p className="mt-3 text-sm text-slate-500 dark:text-gray-400">
          Add holdings to unlock diversification and performance insights.
        </p>
      )}

      {data && !data.empty && (
        <div className="mt-3 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <RiskTile
              label="Diversification score"
              value={`${data.diversificationScore}/100 · ${diversificationBand(data.diversificationScore).label}`}
              sub={`0–39 Concentrated · 40–69 Moderate · 70–100 Diversified. Effective positions: ${data.effectiveN}`}
              level={diversificationBand(data.diversificationScore).level}
            />
            <RiskTile
              label="Largest position"
              value={`${data.maxWeightSymbol} · ${data.maxWeight}%`}
              sub={data.overweightLevel === 'ok'
                ? 'No single stock dominates'
                : data.overweightLevel === 'warn'
                  ? 'Approaching concentrated territory (25%+)'
                  : 'Highly concentrated (35%+)'}
              level={data.overweightLevel}
            />
            <RiskTile
              label="Top sector"
              value={`${data.topSector?.sector} · ${data.topSector?.weight}%`}
              sub={data.sectorLevel === 'ok'
                ? 'Sector exposure looks spread out'
                : 'Heavy sector tilt — check the radar chart'}
              level={data.sectorLevel}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-700 dark:text-gray-200 mb-2 flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-[#2ebd85]" /> Top drivers of returns
              </p>
              <ul className="space-y-1.5">
                {data.drivers.map((d) => (
                  <li
                    key={d.symbol}
                    className="flex items-center justify-between rounded-lg bg-slate-50 dark:bg-gray-700/50 border border-slate-200 dark:border-gray-700 px-3 py-2"
                  >
                    <span className="text-sm font-bold text-slate-900 dark:text-white">{d.symbol}</span>
                    <span className="text-xs text-slate-500 dark:text-gray-400">
                      <span className={`font-semibold ${d.pnl >= 0 ? 'text-[#2ebd85]' : 'text-rose-600'}`}>
                        {fmtMoney(d.pnl)}
                      </span>
                      {` · ${d.contributionPct}% of P&L`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-700 dark:text-gray-200 mb-2 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#2ebd85]" /> Watch list
              </p>
              <ul className="space-y-1.5 text-sm">
                <li className="rounded-lg bg-slate-50 dark:bg-gray-700/50 border border-slate-200 dark:border-gray-700 px-3 py-2 flex items-center justify-between">
                  <span className="text-slate-600 dark:text-gray-300">Biggest loser ($)</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {data.topLoserByValue?.symbol} · <span className="text-rose-600">{fmtMoney(data.topLoserByValue?.pnl)}</span>
                  </span>
                </li>
                <li className="rounded-lg bg-slate-50 dark:bg-gray-700/50 border border-slate-200 dark:border-gray-700 px-3 py-2 flex items-center justify-between">
                  <span className="text-slate-600 dark:text-gray-300">Biggest loser (%)</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {data.topLoserByPct?.symbol} · <span className="text-rose-600">{data.topLoserByPct?.pnlPct}%</span>
                  </span>
                </li>
                {(data.overweightLevel !== 'ok' || data.sectorLevel !== 'ok') && (
                  <li className="rounded-lg border border-yellow-200 dark:border-yellow-800 bg-yellow-50 dark:bg-yellow-900/20 px-3 py-2 flex items-start gap-2 text-yellow-700 dark:text-yellow-300 text-xs">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {data.overweightLevel !== 'ok' && (
                        <>{data.maxWeightSymbol} is {data.maxWeight}% of your portfolio. </>
                      )}
                      {data.sectorLevel !== 'ok' && (
                        <>{data.topSector?.sector} is {data.topSector?.weight}% of exposure. </>
                      )}
                      Consider trimming or adding unrelated positions.
                    </span>
                  </li>
                )}
              </ul>
            </div>
          </div>

          <div className="rounded-lg border border-[#2ebd85]/40 bg-[#f6fcf9] dark:bg-[#0f2d21]/40 px-4 py-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-sm font-semibold text-slate-700 dark:text-gray-200 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#2ebd85]" /> AI summary
              </p>
              {!narrative && !narrativeLoading && (
                <button
                  type="button"
                  onClick={fetchNarrative}
                  className="px-3 py-1.5 rounded-lg bg-[#2ebd85] hover:bg-[#26a070] text-white text-xs font-semibold transition-colors"
                >
                  Generate summary
                </button>
              )}
            </div>
            {narrativeLoading && (
              <div className="mt-2 space-y-1.5 animate-pulse" aria-label="Generating summary">
                <div className="h-3 bg-slate-200 dark:bg-gray-600 rounded w-full" />
                <div className="h-3 bg-slate-200 dark:bg-gray-600 rounded w-5/6" />
                <div className="h-3 bg-slate-200 dark:bg-gray-600 rounded w-2/3" />
              </div>
            )}
            {narrativeError && (
              <div className="mt-2 flex items-center justify-between gap-3">
                <p className="text-xs text-rose-600 dark:text-rose-300">{narrativeError}</p>
                <button onClick={fetchNarrative} className="text-xs font-semibold text-[#2ebd85] hover:underline shrink-0">
                  Retry
                </button>
              </div>
            )}
            {narrative && !narrativeLoading && (
              <>
                <div className="mt-2 space-y-2.5 text-[15px] leading-7 tracking-[-0.01em] text-slate-600 dark:text-gray-300">
                  {narrative.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((line, i) => (
                    <NarrativeBlock key={i} line={line} />
                  ))}
                </div>
                <button onClick={fetchNarrative} className="mt-1 text-xs font-semibold text-[#2ebd85] hover:underline">
                  Regenerate
                </button>
              </>
            )}
            {!narrative && !narrativeLoading && !narrativeError && (
              <p className="mt-1 text-xs text-slate-500 dark:text-gray-400">
                Get a plain-language take on the numbers above, generated on demand.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
