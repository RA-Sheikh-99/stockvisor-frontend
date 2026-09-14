import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import PortfolioInsights from '../../components/PortfolioInsights';
import api from '../../services/api';

vi.mock('../../services/api', () => ({
  default: { get: vi.fn() },
}));

const payload = {
  empty: false,
  holdingCount: 2,
  totalInvested: 2000,
  totalValue: 2300,
  totalPnl: 300,
  totalPnlPct: 15,
  totalDailyPnl: 10,
  dayPct: 0.44,
  maxWeight: 65.22,
  maxWeightSymbol: 'AAPL',
  overweightLevel: 'high',
  hhi: 0.5,
  diversificationScore: 50,
  effectiveN: 2,
  sectorWeights: [
    { sector: 'Technology', weight: 65.22 },
    { sector: 'Energy', weight: 34.78 },
  ],
  topSector: { sector: 'Technology', weight: 65.22 },
  sectorLevel: 'high',
  drivers: [
    { symbol: 'AAPL', pnl: 500, contributionPct: 166.7 },
    { symbol: 'XOM', pnl: -200, contributionPct: -66.7 },
  ],
  topWinnerByValue: { symbol: 'AAPL', pnl: 500, pnlPct: 50 },
  topLoserByValue: { symbol: 'XOM', pnl: -200, contributionPct: 0, pnlPct: -20 },
  topWinnerByPct: { symbol: 'AAPL', pnl: 500, pnlPct: 50 },
  topLoserByPct: { symbol: 'XOM', pnl: -200, pnlPct: -20 },
  holdings: [],
};

describe('PortfolioInsights', () => {
  it('renders risk tiles and drivers from the insights endpoint', async () => {
    api.get.mockResolvedValueOnce({ data: payload });
    render(<PortfolioInsights />);

    await waitFor(() => expect(screen.getByText('Portfolio Insights')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText(/50\/100 · Moderate/)).toBeInTheDocument());
    expect(screen.getByText(/0–39 Concentrated · 40–69 Moderate/)).toBeInTheDocument();
    expect(screen.getByText(/AAPL · 65.22%/)).toBeInTheDocument();
    expect(screen.getByText(/Technology · 65.22%/)).toBeInTheDocument();
    expect(screen.getByText('Top drivers of returns')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/portfolio/insights');
  });

  it('shows the empty state when the portfolio has no holdings', async () => {
    api.get.mockResolvedValueOnce({ data: { ...payload, empty: true } });
    render(<PortfolioInsights />);

    await waitFor(() =>
      expect(screen.getByText(/Add holdings to unlock/)).toBeInTheDocument()
    );
  });

  it('opens the tutorial when the info button is clicked', async () => {
    api.get.mockResolvedValueOnce({ data: payload });
    const onOpenTutorial = vi.fn();
    render(<PortfolioInsights onOpenTutorial={onOpenTutorial} />);

    await waitFor(() => expect(screen.getByText('Portfolio Insights')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /tutorial for portfolio insights/i }));
    expect(onOpenTutorial).toHaveBeenCalledTimes(1);
  });
});
