import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import FeatureRequestDetail from './FeatureRequestDetail';
import { useAuth } from '../context/AuthContext';

jest.mock('../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

global.fetch = jest.fn();

const MOCK_REQUEST = {
  id: 5,
  title: 'Export reports to PDF',
  description: 'Allow exporting monthly analytics directly to PDF.',
  status: 'new',
  status_label: 'New',
  category: 'reporting',
  category_label: 'Reporting',
  tags: 'export, pdf',
  author_name: 'Carla Matos',
  created_at: '2026-10-01T10:00:00Z',
  votes_count: 12,
  has_voted: false,
  can_edit: true,
  can_change_status: true,
};

const MOCK_COMMENTS = [
  {
    id: 101,
    author_name: 'Carla Matos',
    content: 'Seria ótimo ter cabeçalho personalizado.',
    created_at: '2026-10-01T11:00:00Z',
    can_delete: true,
    replies: [
      {
        id: 102,
        parent: 101,
        author_name: 'Maria Santos',
        content: '@Carla Matos Boa ideia, vamos incluir!',
        created_at: '2026-10-01T11:30:00Z',
        can_delete: false,
      },
    ],
  },
];

const MOCK_ACTIVITIES = [
  {
    id: 1,
    description: 'Request submitted by Carla Matos.',
    created_at: '2026-10-01T10:00:00Z',
  },
];

const MOCK_MENTIONS = [
  { id: 1, full_name: 'Carla Matos', role: 'customer', role_label: 'Customer' },
  { id: 2, full_name: 'Maria Santos', role: 'product_owner', role_label: 'Product Owner' },
];

describe('Testes do Ecrã FeatureRequestDetail', () => {
  beforeEach(() => {
    fetch.mockReset();
    useAuth.mockReturnValue({
      token: 'fake-jwt-token',
      user: { id: 1, full_name: 'Carla Matos', role: 'customer', is_admin: false },
    });

    fetch.mockImplementation((url, options) => {
      if (url.endsWith('/requests/5/') && (!options?.method || options.method === 'GET')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_REQUEST });
      }
      if (url.endsWith('/requests/5/comments/') && (!options?.method || options.method === 'GET')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_COMMENTS });
      }
      if (url.endsWith('/requests/5/activity/')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_ACTIVITIES });
      }
      if (url.endsWith('/users/mentions/')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_MENTIONS });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });
  });

  test('Cenário 1: Renderiza detalhes, comentários, subcomentários e botão Edit', async () => {
    render(<FeatureRequestDetail requestId={5} onBack={jest.fn()} onEdit={jest.fn()} />);

    expect(await screen.findByText('Export reports to PDF')).toBeInTheDocument();
    expect(screen.getByText(/Allow exporting monthly analytics/i)).toBeInTheDocument();
    expect(screen.getByText('Comments (2)')).toBeInTheDocument();
    expect(screen.getByText('Seria ótimo ter cabeçalho personalizado.')).toBeInTheDocument();
    expect(screen.getByText(/Boa ideia, vamos incluir!/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Edit$/i })).toBeInTheDocument();
  });

  test('Cenário 2: Permite votar no pedido e atualiza o contador', async () => {
    fetch.mockImplementation((url, options) => {
      if (url.endsWith('/requests/5/vote/') && options?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ voted: true, votes_count: 13 }),
        });
      }
      if (url.endsWith('/requests/5/')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_REQUEST });
      }
      if (url.endsWith('/comments/')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_COMMENTS });
      }
      if (url.endsWith('/activity/')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_ACTIVITIES });
      }
      if (url.endsWith('/mentions/')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_MENTIONS });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    render(<FeatureRequestDetail requestId={5} onBack={jest.fn()} onEdit={jest.fn()} />);

    const voteBtn = await screen.findByRole('button', { name: /Vote · 12/i });
    fireEvent.click(voteBtn);

    expect(await screen.findByRole('button', { name: /Vote · 13/i })).toBeInTheDocument();
  });

  test('Cenário 3: Abre caixa de resposta inline (Reply) e submete subcomentário', async () => {
    fetch.mockImplementation((url, options) => {
      if (url.endsWith('/comments/') && options?.method === 'POST') {
        const body = JSON.parse(options.body);
        return Promise.resolve({
          ok: true,
          json: async () => ({
            id: 103,
            parent: body.parent,
            author_name: 'Carla Matos',
            content: body.content,
            created_at: new Date().toISOString(),
            can_delete: true,
          }),
        });
      }
      if (url.endsWith('/requests/5/')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_REQUEST });
      }
      if (url.endsWith('/comments/')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_COMMENTS });
      }
      if (url.endsWith('/activity/')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_ACTIVITIES });
      }
      if (url.endsWith('/mentions/')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_MENTIONS });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    render(<FeatureRequestDetail requestId={5} onBack={jest.fn()} onEdit={jest.fn()} />);

    await screen.findByText('Seria ótimo ter cabeçalho personalizado.');

    const replyButtons = screen.getAllByRole('button', { name: /Reply/i });
    fireEvent.click(replyButtons[0]);

    const replyTextarea = screen.getByPlaceholderText(/Write a reply/i);
    expect(replyTextarea).toHaveValue('@Carla Matos ');

    fireEvent.change(replyTextarea, {
      target: { value: '@Maria Santos Obrigada pela confirmação!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Post reply/i }));

    expect(await screen.findByText('Comments (3)')).toBeInTheDocument();
    expect(screen.getByText(/Obrigada pela confirmação!/i, { selector: 'p' })).toBeInTheDocument();
  });

  test('Cenário 4: Apaga comentário quando can_delete é verdadeiro', async () => {
    fetch.mockImplementation((url, options) => {
      if (url.endsWith('/comments/101/') && options?.method === 'DELETE') {
        return Promise.resolve({ ok: true, status: 204 });
      }
      if (url.endsWith('/requests/5/')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_REQUEST });
      }
      if (url.endsWith('/comments/')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_COMMENTS });
      }
      if (url.endsWith('/activity/')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_ACTIVITIES });
      }
      if (url.endsWith('/mentions/')) {
        return Promise.resolve({ ok: true, json: async () => MOCK_MENTIONS });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    render(<FeatureRequestDetail requestId={5} onBack={jest.fn()} onEdit={jest.fn()} />);

    await screen.findByText('Seria ótimo ter cabeçalho personalizado.');

    const deleteBtn = screen.getByRole('button', { name: /Delete/i });
    fireEvent.click(deleteBtn);

    await waitFor(() => {
      expect(screen.queryByText('Seria ótimo ter cabeçalho personalizado.')).not.toBeInTheDocument();
    });
  });

  test('Cenário 5: Alterna para a aba Activity e exibe o histórico', async () => {
    render(<FeatureRequestDetail requestId={5} onBack={jest.fn()} onEdit={jest.fn()} />);

    await screen.findByText('Export reports to PDF');
    fireEvent.click(screen.getByRole('button', { name: /^Activity$/i }));

    expect(await screen.findByText('Request submitted by Carla Matos.')).toBeInTheDocument();
  });
});