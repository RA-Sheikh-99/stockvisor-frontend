import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import PortfolioRecommendations from '../../components/PortfolioRecommendations';
import api from '../../services/api';

vi.mock('../../services/api', () => ({
  default: { get: vi.fn() },
}));

const payload = {
  asOf: '2026-09-14T00:00:00Z',
  stale: false,
  gapSectors: ['Healthcare'],
  picks: [
    {
      symbol: 'JNJ',
      name: 'Johnson & Johnson',
      sector: 'Healthcare',
      price: 162.4,
      score: 82,
      slot: 'diversify',
      reasons: ['fills-healthcare-gap', 'analyst-backed'],
      analyst: null,
      explanation: 'Worth researching for the Healthcare gap.',
    },
    {
      symbol: 'XOM',
      name: 'Exxon Mobil',
      sector: 'Energy',
      price: 110.0,
      score: 55,
      slot: 'momentum',
      reasons: ['trending'],
      analyst: null,
      explanation: null,
    },
  ],
};

function renderWithRouter(ui) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe('PortfolioRecommendations', () => {
  it('renders slots, chips, and explanations from the endpoint', async () => {
    api.get.mockResolvedValueOnce({ data: payload });
    renderWithRouter(<PortfolioRecommendations />);

    await waitFor(() => expect(screen.getByText('Recommendations')).toBeInTheDocument());
    expect(await screen.findByText('JNJ')).toBeInTheDocument();
    expect(screen.getByText('To diversify')).toBeInTheDocument();
    expect(screen.getByText('Fills Healthcare gap')).toBeInTheDocument();
    expect(screen.getByText('Analyst-backed')).toBeInTheDocument();
    expect(screen.getByText(/Worth researching for the Healthcare gap/)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/portfolio/recommendations');
  });

  it('falls back to reason copy when explanation is null', async () => {
    api.get.mockResolvedValueOnce({ data: payload });
    renderWithRouter(<PortfolioRecommendations />);

    await waitFor(() => expect(screen.getByText('XOM')).toBeInTheDocument());
    expect(screen.getByText(/Suggested for Trending/)).toBeInTheDocument();
  });

  it('dismisses a pick and keeps it hidden', async () => {
    api.get.mockResolvedValueOnce({ data: payload });
    renderWithRouter(<PortfolioRecommendations />);

    await waitFor(() => expect(screen.getByText('JNJ')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /dismiss JNJ/i }));
    expect(screen.queryByText('JNJ')).not.toBeInTheDocument();
    expect(screen.getByText('XOM')).toBeInTheDocument();
    localStorage.removeItem('sv_dismissed_recs');
  });

  it('refresh restores dismissed picks', async () => {
    api.get
      .mockResolvedValueOnce({ data: payload })
      .mockResolvedValueOnce({ data: payload });
    renderWithRouter(<PortfolioRecommendations />);

    await waitFor(() => expect(screen.getByText('JNJ')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /dismiss JNJ/i }));
    fireEvent.click(screen.getByRole('button', { name: /dismiss XOM/i }));
    expect(screen.getByText(/You dismissed every suggestion/)).toBeInTheDocument();

    const callsBefore = api.get.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /^refresh recommendations$/i }));

    await waitFor(() => expect(screen.getByText('JNJ')).toBeInTheDocument());
    expect(screen.getByText('XOM')).toBeInTheDocument();
    expect(api.get.mock.calls.length).toBe(callsBefore + 1);
    localStorage.removeItem('sv_dismissed_recs');
  });

  it('shows the balanced-portfolio empty state', async () => {
    api.get.mockResolvedValueOnce({ data: { ...payload, picks: [] } });
    renderWithRouter(<PortfolioRecommendations />);

    await waitFor(() =>
      expect(screen.getByText(/No strong gaps right now/)).toBeInTheDocument()
    );
  });

  it('opens the tutorial when the info button is clicked', async () => {
    api.get.mockResolvedValueOnce({ data: payload });
    const onOpenTutorial = vi.fn();
    renderWithRouter(<PortfolioRecommendations onOpenTutorial={onOpenTutorial} />);

    await waitFor(() => expect(screen.getByText('Recommendations')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /tutorial for recommendations/i }));
    expect(onOpenTutorial).toHaveBeenCalledTimes(1);
  });
});
