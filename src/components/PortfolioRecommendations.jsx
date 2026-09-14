import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlaskConical, Info, RefreshCw, Sparkles, X } from 'lucide-react';
import api from '../services/api';

const DISMISSED_KEY = 'sv_dismissed_recs';

const SLOT_COPY = {
  diversify: 'To diversify',
  soother: 'To balance',
  momentum: 'Momentum idea',
  discovery: 'Discovery',
};

function prettifySlug(slug) {
  return slug
    .split('-')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function reasonCopy(code) {
  if (code === 'analyst-backed') return 'Analyst-backed';
  if (code === 'trending') return 'Trending';
  if (code === 'watchlist-unheld') return 'On your watchlist';
  if (code === 'diversifier') return 'Diversifier';
  const gap = code.match(/^fills-(.+)-gap$/);
  if (gap) return `Fills ${prettifySlug(gap[1])} gap`;
  return prettifySlug(code);
}

function loadDismissed() {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

function ScoreBar({ score }) {
  const pct = Math.max(0, Math.min(100, Number(score) || 0));
  return (
    <div className="w-24 bg-slate-200 dark:bg-gray-600 rounded-full h-1.5" title={`Score ${score}`}>
      <div className="bg-[#35cc8e] h-1.5 rounded-full" style={{ width: `${pct}%` }} />
    </div>
  );
}

export default function PortfolioRecommendations({ refreshSignal = 0, onOpenTutorial }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [dismissed, setDismissed] = useState(loadDismissed);

  const fetchRecs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: payload } = await api.get('/portfolio/recommendations');
      setData(payload);
    } catch {
      setError('Could not load recommendations. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRecs();
  }, [fetchRecs, refreshSignal]);

  const handleRefresh = useCallback(() => {
    // Dismissals persist in localStorage, so a plain refetch would keep
    // everything hidden — clear them first so refresh truly restores.
    setDismissed(new Set());
    try {
      localStorage.removeItem(DISMISSED_KEY);
    } catch {
      /* storage unavailable — nothing persisted to clear */
    }
    fetchRecs();
  }, [fetchRecs]);

  const dismiss = useCallback((symbol) => {    setDismissed((prev) => {
      const next = new Set(prev);
      next.add(symbol);
      try {
        localStorage.setItem(DISMISSED_KEY, JSON.stringify([...next]));
      } catch {
        /* storage unavailable — dismissal lasts for this session */
      }
      return next;
    });
  }, []);

  const picks = useMemo(
    () => (data?.picks || []).filter((p) => !dismissed.has(p.symbol)),
    [data, dismissed]
  );

  return (
    <section
      aria-label="Portfolio recommendations"
      className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-[#2ebd85] p-4 flex flex-col max-h-[460px] h-full"
    >
      <div className="flex items-center justify-between mb-1 shrink-0">
        <div>
          <h3 className="flex items-center gap-1.5 text-base font-bold text-slate-900 dark:text-white">
            Recommendations
            {onOpenTutorial && (
              <button
                type="button"
                onClick={onOpenTutorial}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition-colors hover:border-[#2ebd85] hover:text-[#2ebd85] dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:border-[#2ebd85] dark:hover:text-[#4cc99b]"
                title="Open tutorial for recommendations"
                aria-label="Open tutorial for recommendations"
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            )}
          </h3>
          <p className="text-xs text-slate-500 dark:text-gray-400">
            Stocks worth researching, based on your gaps and market context. Not financial advice.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={loading}
          className="p-2 text-slate-500 dark:text-gray-400 hover:text-[#2ebd85] transition-colors"
          title="Refresh recommendations"
          aria-label="Refresh recommendations"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {loading && !data && (
        <div className="mt-3 space-y-2" aria-label="Loading recommendations">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-lg bg-slate-100 dark:bg-gray-700/50 px-4 py-3 animate-pulse">
              <div className="h-4 w-32 bg-slate-200 dark:bg-gray-600 rounded mb-2" />
              <div className="h-3 w-full bg-slate-200 dark:bg-gray-600 rounded" />
            </div>
          ))}
        </div>
      )}

      {error && !data && (
        <div className="mt-3 flex items-center justify-between rounded-lg bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 px-4 py-3">
          <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>
          <button onClick={fetchRecs} className="text-sm font-semibold text-[#2ebd85] hover:underline">
            Retry
          </button>
        </div>
      )}

      {data && picks.length === 0 && !loading && (
        <p className="mt-3 text-sm text-slate-500 dark:text-gray-400">
          {(data.picks || []).length === 0
            ? 'No strong gaps right now — your portfolio looks balanced. Check back after your next trade.'
            : 'You dismissed every suggestion. Refresh to see them again, or clear them by refreshing recommendations.'}
        </p>
      )}

      {picks.length > 0 && (
        <ul className="mt-2 space-y-1.5 overflow-y-auto min-h-0 pr-1">
          {picks.map((pick) => (
            <li
              key={pick.symbol}
              className="rounded-lg bg-slate-50 dark:bg-gray-700/50 border border-slate-200 dark:border-gray-700 px-3 py-2"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="text-sm font-bold text-slate-900 dark:text-white shrink-0">{pick.symbol}</span>
                  <span className="text-xs text-slate-500 dark:text-gray-400 truncate">{pick.name}</span>
                  <span className="inline-flex shrink-0 px-2 py-0.5 rounded text-xs font-semibold bg-[#edfaf4] text-[#2ebd85] dark:bg-[#114832]/30 dark:text-[#4cc99b]">
                    {SLOT_COPY[pick.slot] || pick.slot}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    ${Number(pick.price || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <ScoreBar score={pick.score} />
                  <button
                    type="button"
                    onClick={() => dismiss(pick.symbol)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors"
                    title={`Dismiss ${pick.symbol}`}
                    aria-label={`Dismiss ${pick.symbol}`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                {(pick.reasons || []).map((reason) => (
                  <span
                    key={reason}
                    className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium border border-[#2ebd85]/40 text-[#1f8f66] dark:text-[#7de0b8]"
                  >
                    {reasonCopy(reason)}
                  </span>
                ))}
              </div>
              <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-gray-300 flex items-start gap-1.5">
                {pick.explanation ? (
                  <>
                    <Sparkles className="w-3.5 h-3.5 mt-1 shrink-0 text-[#2ebd85]" />
                    <span>{pick.explanation}</span>
                  </>
                ) : (
                  <>
                    <FlaskConical className="w-3.5 h-3.5 mt-1 shrink-0 text-slate-400" />
                    <span>
                      Suggested for {(pick.reasons || []).map(reasonCopy).join(', ') || 'your portfolio mix'}.
                    </span>
                  </>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
