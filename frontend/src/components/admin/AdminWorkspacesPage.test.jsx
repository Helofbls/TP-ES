import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import AdminWorkspacesPage from './AdminWorkspacesPage';
import { useAuth } from '../../context/AuthContext';

jest.mock('../../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

global.fetch = jest.fn();

const WORKSPACES = [
  { id: 1, name: 'Team A — Web', members_count: 6, backlog_items: 42, is_archived: false, sprint_length_weeks: 2, estimation: 'story_points' },
  { id: 3, name: 'Pilot 2025', members_count: 1, backlog_items: 58, is_archived: true, sprint_length_weeks: 2, estimation: 'story_points' },
];
const PEOPLE = [
  { id: 1, full_name: 'Maria Santos', role: 'product_owner' },
  { id: 2, full_name: 'Diogo Ferreira', role: 'developer' },
];

const json = (data, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(data) });

// Responde a cada pedido conforme o endereço e o método
const mockApi = (extra = () => null) => {
  fetch.mockImplementation((url, options = {}) => {
    const custom = extra(url, options);
    if (custom) return custom;
    if (url.endsWith('/workspaces/') && !options.method) return json(WORKSPACES);
    if (url.endsWith('/users/mentions/')) return json(PEOPLE);
    return json({}, false);
  });
};

describe('Testes do Ecrã P23 - AdminWorkspacesPage', () => {
  beforeEach(() => {
    fetch.mockReset();
    useAuth.mockReturnValue({ token: 'admin-jwt', user: { id: 1, full_name: 'Maria Santos', is_admin: true } });
    mockApi();
  });

  test('mostra os workspaces com membros, itens de backlog e estado', async () => {
    render(<AdminWorkspacesPage />);

    const active = await screen.findByTestId('workspace-1');
    expect(within(active).getByText('Team A — Web')).toBeInTheDocument();
    expect(within(active).getByText('Active')).toBeInTheDocument();
    expect(within(active).getByText('6 members · 42 backlog items')).toBeInTheDocument();
    expect(within(screen.getByTestId('workspace-3')).getByText('Archived')).toBeInTheDocument();
    expect(within(screen.getByTestId('workspace-3')).getByText('1 member · 58 backlog items')).toBeInTheDocument();
  });

  test('nome repetido (sem distinguir maiúsculas) mostra o erro e bloqueia o botão', async () => {
    render(<AdminWorkspacesPage />);
    await screen.findByTestId('workspace-1');

    fireEvent.click(screen.getByRole('button', { name: /create workspace/i }));
    fireEvent.change(screen.getByLabelText(/name \*/i), { target: { value: 'pilot 2025' } });

    expect(screen.getByText(/a workspace with this name already exists/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /save and create/i })).toBeDisabled();
  });

  test('cria um workspace com os membros escolhidos e mostra a confirmação', async () => {
    let created = null;
    mockApi((url, options) => {
      if (url.endsWith('/workspaces/') && options.method === 'POST') {
        created = JSON.parse(options.body);
        return json({ id: 9 }, true);
      }
      return null;
    });
    render(<AdminWorkspacesPage />);
    await screen.findByTestId('workspace-1');

    fireEvent.click(screen.getByRole('button', { name: /create workspace/i }));
    fireEvent.change(screen.getByLabelText(/name \*/i), { target: { value: 'Team B — Mobile' } });
    fireEvent.change(screen.getByLabelText(/sprint length/i), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText(/estimation/i), { target: { value: 'hours' } });
    fireEvent.click(screen.getByRole('button', { name: /diogo ferreira/i }));
    fireEvent.click(screen.getByRole('button', { name: /save and create/i }));

    expect(await screen.findByText(/workspace “team b — mobile” created and members notified/i)).toBeInTheDocument();
    expect(created).toEqual({
      name: 'Team B — Mobile',
      description: '',
      sprint_length_weeks: 3,
      estimation: 'hours',
      members: [1, 2],
    });
  });

  test('mostra o erro que o servidor devolve ao criar', async () => {
    mockApi((url, options) =>
      url.endsWith('/workspaces/') && options.method === 'POST'
        ? json({ name: ['A workspace with this name already exists.'] }, false)
        : null,
    );
    render(<AdminWorkspacesPage />);
    await screen.findByTestId('workspace-1');

    fireEvent.click(screen.getByRole('button', { name: /create workspace/i }));
    fireEvent.change(screen.getByLabelText(/name \*/i), { target: { value: 'Outro' } });
    fireEvent.click(screen.getByRole('button', { name: /save and create/i }));

    expect(await screen.findByText(/a workspace with this name already exists\./i)).toBeInTheDocument();
  });

  test('arquivar pede confirmação e só depois chama o servidor', async () => {
    mockApi((url, options) =>
      url.endsWith('/workspaces/1/archive/') && options.method === 'POST'
        ? json({ ...WORKSPACES[0], is_archived: true })
        : null,
    );
    render(<AdminWorkspacesPage />);
    await screen.findByTestId('workspace-1');

    fireEvent.click(screen.getByRole('button', { name: 'Archive Team A — Web' }));
    expect(screen.getByText(/archive “team a — web”\?/i)).toBeInTheDocument();
    expect(fetch.mock.calls.some(([url]) => url.endsWith('/archive/'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));

    expect(await screen.findByText(/workspace archived\. history and metrics were kept/i)).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByTestId('workspace-1')).getByText('Archived')).toBeInTheDocument());
  });

  test('restaurar volta a ativar sem pedir confirmação', async () => {
    mockApi((url, options) =>
      url.endsWith('/workspaces/3/restore/') && options.method === 'POST'
        ? json({ ...WORKSPACES[1], is_archived: false })
        : null,
    );
    render(<AdminWorkspacesPage />);
    await screen.findByTestId('workspace-3');

    fireEvent.click(screen.getByRole('button', { name: 'Restore Pilot 2025' }));

    expect(await screen.findByText(/“pilot 2025” was restored/i)).toBeInTheDocument();
    expect(within(screen.getByTestId('workspace-3')).getByText('Active')).toBeInTheDocument();
  });

  test('mostra um erro se não conseguir carregar', async () => {
    fetch.mockImplementation(() => json({}, false));
    render(<AdminWorkspacesPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load the workspaces/i);
  });
});
