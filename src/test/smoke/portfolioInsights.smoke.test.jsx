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

  it('generates the AI summary on demand', async () => {
    api.get
      .mockResolvedValueOnce({ data: payload })
      .mockResolvedValueOnce({ data: { narrative: '• Tech is driving returns. Not financial advice.', model: 'test-model' } });
    render(<PortfolioInsights />);

    await waitFor(() => expect(screen.getByText('AI summary')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /generate summary/i }));

    await waitFor(() => expect(screen.getByText(/Tech is driving returns/)).toBeInTheDocument());
    expect(api.get).toHaveBeenCalledWith('/portfolio/insights/narrative');
  });

  it('shows a retry affordance when the AI summary fails', async () => {
    api.get
      .mockResolvedValueOnce({ data: payload })
      .mockRejectedValueOnce(new Error('LLM down'));
    render(<PortfolioInsights />);

    await waitFor(() => expect(screen.getByText('AI summary')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /generate summary/i }));

    await waitFor(() => expect(screen.getByText(/Could not generate the AI summary/)).toBeInTheDocument());
  });

  it('renders markdown narratives with highlighted figures', async () => {
    const markdown =
      '### 1. What your diversification score means\n' +
      'Your score is **73/100** in the **70–100** range and AMD is **38.96%**.\n' +
      '### 2. What is driving your returns\n' +
      'AMD contributed **$882,260.00** while XOM lost **$-200.00**.\n' +
      'Not financial advice.';
    api.get
      .mockResolvedValueOnce({ data: payload })
      .mockResolvedValueOnce({ data: { narrative: markdown, model: 'test-model' } });
    render(<PortfolioInsights />);

    await waitFor(() => expect(screen.getByText('AI summary')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /generate summary/i }));

    await waitFor(() => expect(screen.getByText(/What your diversification score means/)).toBeInTheDocument());
    expect(screen.getByText('$882,260.00')).toHaveClass('text-sky-700');
    expect(screen.getByText('$-200.00')).toHaveClass('text-rose-600');
    expect(screen.getByText('38.96%')).toHaveClass('text-sky-700');
  });

  it('recognizes bare section headings without markdown numbering', async () => {
    const plain =
      'What your diversification score means\n' +
      'Your score is 73 out of 100, which is Diversified.\n' +
      'What to keep an eye on\n' +
      'AMD is 38.96% of value.\n' +
      'Not financial advice.';
    api.get
      .mockResolvedValueOnce({ data: payload })
      .mockResolvedValueOnce({ data: { narrative: plain, model: 'test-model' } });
    render(<PortfolioInsights />);

    await waitFor(() => expect(screen.getByText('AI summary')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /generate summary/i }));

    await waitFor(() => expect(screen.getByText('73 out of 100')).toHaveClass('text-sky-700'));
    const headings = screen.getAllByRole('heading', { level: 4 });
    expect(headings.map((h) => h.textContent)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('What your diversification score means'),
        expect.stringContaining('What to keep an eye on'),
      ])
    );
  });
});
