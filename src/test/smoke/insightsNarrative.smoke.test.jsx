import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import InsightsNarrative from '../../components/InsightsNarrative';
import api from '../../services/api';

vi.mock('../../services/api', () => ({
  default: { get: vi.fn() },
}));

describe('InsightsNarrative', () => {
  it('starts folded and generates the summary on demand', async () => {
    api.get.mockResolvedValueOnce({
      data: { narrative: '• Tech is driving returns. Not financial advice.', model: 'test-model' },
    });
    render(<InsightsNarrative />);

    expect(screen.getByText('AI summary')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /generate summary/i }));

    await waitFor(() => expect(screen.getByText(/Tech is driving returns/)).toBeInTheDocument());
    expect(api.get).toHaveBeenCalledWith('/portfolio/insights/narrative');
  });

  it('shows a retry affordance when generation fails', async () => {
    api.get.mockRejectedValueOnce(new Error('LLM down'));
    render(<InsightsNarrative />);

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
    api.get.mockResolvedValueOnce({ data: { narrative: markdown, model: 'test-model' } });
    render(<InsightsNarrative />);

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
    api.get.mockResolvedValueOnce({ data: { narrative: plain, model: 'test-model' } });
    render(<InsightsNarrative />);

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

  it('renders the fourth research-next section', async () => {
    const markdown =
      '### 4. What to research next\n' +
      'Consider researching **JNJ** for the **Healthcare** gap at **12%** weight.\n' +
      'Not financial advice.';
    api.get.mockResolvedValueOnce({ data: { narrative: markdown, model: 'test-model' } });
    render(<InsightsNarrative />);

    fireEvent.click(screen.getByRole('button', { name: /generate summary/i }));

    await waitFor(() => expect(screen.getByText(/What to research next/)).toBeInTheDocument());
    expect(screen.getByText('JNJ')).toHaveClass('font-semibold');
    expect(screen.getByText('12%')).toHaveClass('text-sky-700');
  });

  it('drops lone number lines before section titles', async () => {
    const loose =
      '1\n' +
      'What your diversification score means\n' +
      'Your score is 73 out of 100.\n' +
      'Not financial advice.';
    api.get.mockResolvedValueOnce({ data: { narrative: loose, model: 'test-model' } });
    render(<InsightsNarrative />);

    fireEvent.click(screen.getByRole('button', { name: /generate summary/i }));

    await waitFor(() => expect(screen.getByText(/What your diversification score means/)).toBeInTheDocument());
    // Only the heading badge should render a "1" — no stray number paragraph.
    expect(screen.getAllByText('1')).toHaveLength(1);
  });

  it('opens the tutorial when the info button is clicked', async () => {
    const onOpenTutorial = vi.fn();
    render(<InsightsNarrative onOpenTutorial={onOpenTutorial} />);

    fireEvent.click(screen.getByRole('button', { name: /tutorial for AI summary/i }));
    expect(onOpenTutorial).toHaveBeenCalledTimes(1);
  });
});
