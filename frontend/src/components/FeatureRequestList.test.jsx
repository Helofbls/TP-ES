import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import FeatureRequestList from './FeatureRequestList';
import { useAuth } from '../context/AuthContext';

jest.mock('../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

global.fetch = jest.fn();

const MOCK_LIST = [
  {
    id: 1,
    title: 'Dark mode',
    description: 'Tema escuro global',
    status: 'approved',
    status_label: 'Approved',
    category: 'ui_ux',
    category_label: 'UI / UX',
    tags: 'theme, dark',
    author_name: 'Carla Matos',
    created_at: '2026-10-02T09:00:00Z',
    votes_count: 20,
    has_voted: false,
  },
  {
    id: 2,
    title: 'Slack integration',
    description: 'Alertas no Slack',
    status: 'new',
    status_label: 'New',
    category: 'integration',
    category_label: 'Integration',
    tags: 'slack',
    author_name: 'Diogo Ferreira',
    created_at: '2026-10-03T14:00:00Z',
    votes_count: 8,
    has_voted: true,
  },
];

describe('Testes do Ecrã FeatureRequestList', () => {
  beforeEach(() => {
    fetch.mockReset();
    useAuth.mockReturnValue({
      token: 'fake-jwt-token',
      user: { full_name: 'Carla Matos', role: 'customer', is_admin: false },
    });

    fetch.mockResolvedValue({
      ok: true,
      json: async () => MOCK_LIST,
    });
  });

  test('Cenário 1: Lista os pedidos e permite filtrar pela pesquisa', async () => {
    render(<FeatureRequestList onNewRequest={jest.fn()} onSelectRequest={jest.fn()} />);

    expect(await screen.findByText('Dark mode')).toBeInTheDocument();
    expect(screen.getByText('Slack integration')).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/Search/i);
    fireEvent.change(searchInput, { target: { value: 'Slack' } });

    expect(screen.queryByText('Dark mode')).not.toBeInTheDocument();
    expect(screen.getByText('Slack integration')).toBeInTheDocument();
  });

  test('Cenário 2: Ao clicar num pedido abre o ecrã de detalhe', async () => {
    const onSelectMock = jest.fn();
    render(<FeatureRequestList onNewRequest={jest.fn()} onSelectRequest={onSelectMock} />);

    const item = await screen.findByText('Dark mode');
    fireEvent.click(item);

    expect(onSelectMock).toHaveBeenCalledWith(1);
  });
});