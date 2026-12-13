import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import PrioritizationPage from './PrioritizationPage';

let mockUser = { role: 'product_owner' };
jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ token: 'tok', user: mockUser }),
}));

const item = (id, title, extra = {}) => ({
  id,
  title,
  votes: 10 - id,
  status: 'new',
  status_display: 'New',
  position: id,
  impact: null,
  story_points: null,
  roi: null,
  estimated_by: null,
  estimated_at: null,
  ...extra,
});

const ITEMS = [
  item(1, 'Export reports', { impact: 'high', story_points: 8, roi: 3.8, estimated_by: 'Diogo' }),
  item(2, 'Dark mode'),
  item(3, 'Slack integration', { impact: 'high', story_points: 4, roi: 7.5 }),
];

const jsonResponse = (data, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(data) });

let calls;
const mockApi = (overrides = {}) => {
  calls = [];
  const handlers = {
    list: () => jsonResponse({ items: ITEMS }),
    order: (body) => jsonResponse({ items: body.order.map((id) => ITEMS.find((i) => i.id === id)) }),
    estimate: (body, id) =>
      jsonResponse({
        ...ITEMS.find((i) => i.id === id),
        impact: body.impact,
        story_points: body.story_points,
        roi: body.impact === 'high' ? 30 / body.story_points : null,
        estimated_by: 'Me',
      }),
    ai: () => jsonResponse({ sufficient: false, estimated: 1, needed: 3 }),
    ...overrides,
  };
  global.fetch = jest.fn((url, options = {}) => {
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ url, method, body });
    if (url.endsWith('/prioritization/order/')) return handlers.order(body);
    if (url.endsWith('/prioritization/ai-suggestion/')) return handlers.ai();
    const est = url.match(/prioritization\/(\d+)\/estimate\/$/);
    if (est) return handlers.estimate(body, Number(est[1]));
    return handlers.list();
  });
};

const rowTitles = () => screen.getAllByRole('button', { name: /^(Export reports|Dark mode|Slack integration)$/ }).map((b) => b.textContent);

beforeEach(() => {
  mockUser = { role: 'product_owner' };
});

describe('PrioritizationPage', () => {
  test('mostra os pedidos pela ordem recebida e os detalhes do primeiro', async () => {
    mockApi();
    render(<PrioritizationPage />);
    await screen.findByRole('button', { name: 'Export reports' });
    expect(rowTitles()).toEqual(['Export reports', 'Dark mode', 'Slack integration']);
    expect(screen.getByText('3.8 (impact ÷ effort)')).toBeTruthy();
  });

  test('a vista Estimates & ROI mostra ROI e "Pending estimate"', async () => {
    mockApi();
    render(<PrioritizationPage />);
    await screen.findByRole('button', { name: 'Export reports' });

    fireEvent.click(screen.getByRole('tab', { name: 'Estimates & ROI' }));
    expect(screen.getAllByText('8 SP').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Pending estimate').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Hours' }));
    expect(screen.getAllByText('48 h').length).toBeGreaterThan(0);
  });

  test('mover um pedido para baixo guarda a nova ordem', async () => {
    mockApi();
    render(<PrioritizationPage />);
    await screen.findByRole('button', { name: 'Export reports' });

    fireEvent.click(screen.getByRole('button', { name: 'Move Export reports down' }));
    await waitFor(() => expect(rowTitles()).toEqual(['Dark mode', 'Export reports', 'Slack integration']));
    const put = calls.find((c) => c.method === 'PUT' && c.url.endsWith('/prioritization/order/'));
    expect(put.body).toEqual({ order: [2, 1, 3] });
    expect(await screen.findByText(/Saved/)).toBeTruthy();
  });

  test('se gravar falhar, repõe a ordem anterior e permite repetir', async () => {
    let fail = true;
    mockApi({
      order: (body) =>
        fail
          ? Promise.reject(new Error('network'))
          : jsonResponse({ items: body.order.map((id) => ITEMS.find((i) => i.id === id)) }),
    });
    render(<PrioritizationPage />);
    await screen.findByRole('button', { name: 'Export reports' });

    fireEvent.click(screen.getByRole('button', { name: 'Move Export reports down' }));
    expect(await screen.findByText('Error saving new priority.')).toBeTruthy();
    expect(rowTitles()).toEqual(['Export reports', 'Dark mode', 'Slack integration']);

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => expect(rowTitles()).toEqual(['Dark mode', 'Export reports', 'Slack integration']));
    expect(screen.queryByText('Error saving new priority.')).toBeNull();
  });

  test('"Sort by ROI" ordena do maior ROI para o menor, sem estimativa no fim', async () => {
    mockApi();
    render(<PrioritizationPage />);
    await screen.findByRole('button', { name: 'Export reports' });

    fireEvent.click(screen.getByRole('tab', { name: 'Estimates & ROI' }));
    fireEvent.click(screen.getByRole('button', { name: /sort by roi/i }));
    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT' && c.url.endsWith('/prioritization/order/'));
      expect(put.body).toEqual({ order: [3, 1, 2] });
    });
  });

  test('clientes não podem reordenar nem estimar', async () => {
    mockUser = { role: 'customer' };
    mockApi();
    render(<PrioritizationPage />);
    await screen.findByRole('button', { name: 'Export reports' });

    expect(screen.queryByRole('button', { name: 'Move Export reports down' })).toBeNull();
    expect(screen.queryByRole('button', { name: /save estimate/i })).toBeNull();
    expect(screen.getByText(/Only Product Owners and Scrum Masters can reorder/)).toBeTruthy();
  });

  test('um developer pode guardar uma estimativa', async () => {
    mockUser = { role: 'developer' };
    mockApi();
    render(<PrioritizationPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Dark mode' }));
    expect(screen.getByText('Add estimate')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Business impact', { selector: 'select' }), { target: { value: 'high' } });
    fireEvent.change(screen.getByLabelText('Story points'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: /save estimate/i }));

    expect(await screen.findByText('Estimate saved.')).toBeTruthy();
    const put = calls.find((c) => c.url.endsWith('/prioritization/2/estimate/'));
    expect(put.body).toEqual({ impact: 'high', story_points: 5 });
    expect(screen.getByText('6 (impact ÷ effort)')).toBeTruthy();
  });

  test('a estimativa exige story points', async () => {
    mockApi();
    render(<PrioritizationPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Dark mode' }));
    fireEvent.click(screen.getByRole('button', { name: /save estimate/i }));
    expect(screen.getByText('Enter the story points (1 or more).')).toBeTruthy();
    expect(calls.some((c) => c.url.includes('/estimate/'))).toBe(false);
  });

  test('sugestões de IA: dados insuficientes', async () => {
    mockApi();
    render(<PrioritizationPage />);
    await screen.findByRole('button', { name: 'Export reports' });

    fireEvent.click(screen.getByRole('button', { name: /see ai suggestions/i }));
    expect(await screen.findByText('Insufficient data')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /apply ai order/i })).toBeNull();
  });

  test('sugestões de IA: aplicar a ordem sugerida', async () => {
    mockApi({
      ai: () =>
        jsonResponse({
          sufficient: true,
          suggestion: [
            { id: 3, title: 'Slack integration', why: 'High impact.' },
            { id: 1, title: 'Export reports', why: 'Most voted.' },
            { id: 2, title: 'Dark mode', why: 'Needs an estimate first.' },
          ],
        }),
    });
    render(<PrioritizationPage />);
    await screen.findByRole('button', { name: 'Export reports' });

    fireEvent.click(screen.getByRole('button', { name: /see ai suggestions/i }));
    expect(await screen.findByText('High impact.')).toBeTruthy();
    expect(screen.getByText('Most voted.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /apply ai order/i }));
    await waitFor(() => expect(rowTitles()).toEqual(['Slack integration', 'Export reports', 'Dark mode']));
  });
});
