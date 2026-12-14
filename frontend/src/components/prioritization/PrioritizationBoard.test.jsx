import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PrioritizationBoard from './PrioritizationBoard';

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ token: 't', user: { role: 'product_owner' } }),
}));

const ITEMS = [
  { id: 1, title: 'Export reports to PDF', votes: 4, category: 'reporting', category_label: 'Reporting', impact: 'high', story_points: 5, in_backlog: false },
  { id: 2, title: 'Dark mode', votes: 3, category: 'ui_ux', category_label: 'UI / UX', impact: null, story_points: null, in_backlog: false },
];

beforeEach(() => {
  global.fetch = jest.fn((url) =>
    Promise.resolve({
      ok: true,
      json: async () => (url.endsWith('ai-suggestion/') ? { sufficient: false } : { items: ITEMS }),
    })
  );
});

test('mostra os pedidos ordenados com impacto e esforço', async () => {
  render(<PrioritizationBoard />);
  expect(await screen.findByText('Export reports to PDF')).toBeInTheDocument();
  expect(screen.getByText('Impact:High')).toBeInTheDocument();
  expect(screen.getByText('Effort:Med')).toBeInTheDocument();
});

test('a seta para baixo guarda a nova ordem', async () => {
  render(<PrioritizationBoard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Move Export reports to PDF down' }));
  await waitFor(() =>
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('order/'),
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ order: [2, 1] }) })
    )
  );
});

test('envia os pedidos selecionados para o backlog', async () => {
  render(<PrioritizationBoard />);
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Dark mode' }));
  fireEvent.click(screen.getByRole('button', { name: /Send selected to backlog/ }));
  await waitFor(() =>
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('backlog/'),
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ ids: [2] }) })
    )
  );
});
