import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import BacklogPage from './BacklogPage';
import { useAuth } from '../../context/AuthContext';

jest.mock('../../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

const TEAMS = [{ id: 1, name: 'Team A', owner: 99 }];
const SPRINT = {
  id: 7, team: 1, name: 'Sprint 1', goal: 'Ship dark mode', start_date: '2026-12-01', end_date: '2026-12-14',
  capacity_points: 10, status: 'active',
};
const BACKLOG_STORY = {
  id: 21, code: 'US-21', goal: 'to use dark mode', feature_request_title: 'Dark mode', story_points: 5, status: 'todo', sprint: null,
};
const SPRINT_STORY = {
  id: 22, code: 'US-22', goal: 'to switch theme', feature_request_title: 'Dark mode', story_points: 3, status: 'todo', sprint: 7,
};

const jsonResponse = (data, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => data });

const mockApi = () => {
  global.fetch = jest.fn((url, options = {}) => {
    const method = options.method || 'GET';
    if (url.endsWith('/teams/')) return jsonResponse(TEAMS);
    if (url.includes('/sprints/?team=1')) return jsonResponse([SPRINT]);
    if (url.includes('/user-stories/?team=1')) return jsonResponse([BACKLOG_STORY, SPRINT_STORY]);
    if (url.endsWith('/teams/1/assigned-requests/')) {
      return jsonResponse([{ id: 5, title: 'Dark mode', status: 'approved' }, { id: 6, title: 'Old idea', status: 'new' }]);
    }
    if (url.endsWith('/user-stories/') && method === 'POST') {
      return jsonResponse({ id: 30, code: 'US-30', feature_request_title: 'Dark mode', status: 'todo', ...JSON.parse(options.body) }, 201);
    }
    if (url.endsWith('/sprints/') && method === 'POST') {
      return jsonResponse({ ...SPRINT, ...JSON.parse(options.body), id: 8, status: 'planned' }, 201);
    }
    const patch = url.match(/\/user-stories\/(\d+)\/$/);
    if (patch && method === 'PATCH') {
      const story = [BACKLOG_STORY, SPRINT_STORY].find((item) => item.id === Number(patch[1]));
      return jsonResponse({ ...story, ...JSON.parse(options.body) });
    }
    return jsonResponse({});
  });
};

const asUser = (user) => useAuth.mockReturnValue({ token: 'abc', user });

// A página abre no separador "Search & filters"; as sprints estão em "Sprint board"
const renderSprintBoard = () => {
  render(<BacklogPage />);
  fireEvent.click(screen.getByRole('button', { name: /sprint board/i }));
};

describe('Backlog & sprints (P9)', () => {
  beforeEach(() => mockApi());

  test('Cenário 1: um cliente não vê o backlog', () => {
    asUser({ id: 30, role: 'customer', is_admin: false });
    render(<BacklogPage />);
    expect(screen.getByText(/only available to the product team/i)).toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('Abre no separador de pesquisa por defeito', async () => {
    asUser({ id: 2, role: 'scrum_master', is_admin: false });
    render(<BacklogPage />);
    expect(await screen.findByText('Backlog search & filters')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New sprint/i })).not.toBeInTheDocument();
  });

  test('Cenário 2: mostra o backlog, a sprint ativa e a capacidade', async () => {
    asUser({ id: 2, role: 'scrum_master', is_admin: false });
    renderSprintBoard();
    expect(await screen.findByText('I want to use dark mode')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Capacity: 3 / 10 pts')).toBeInTheDocument();
    expect(within(screen.getByLabelText('To do')).getByText('I want to switch theme')).toBeInTheDocument();
  });

  test('Cenário 3: o Scrum Master põe uma story na sprint', async () => {
    asUser({ id: 2, role: 'scrum_master', is_admin: false });
    renderSprintBoard();
    fireEvent.click(await screen.findByRole('button', { name: /Add to Sprint 1/i }));
    await waitFor(() => expect(screen.getByText('Capacity: 8 / 10 pts')).toBeInTheDocument());
    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:8000/api/user-stories/21/',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ sprint: 7 }) })
    );
  });

  test('Cenário 4: o developer move a story no quadro mas não planeia', async () => {
    asUser({ id: 3, role: 'developer', is_admin: false });
    renderSprintBoard();
    fireEvent.click(await screen.findByRole('button', { name: 'Move US-22 forward' }));
    await waitFor(() =>
      expect(within(screen.getByLabelText('In progress')).getByText('I want to switch theme')).toBeInTheDocument()
    );
    expect(screen.queryByRole('button', { name: /New sprint/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add to Sprint 1/i })).not.toBeInTheDocument();
  });

  test('Cenário 5: criar uma sprint nova', async () => {
    asUser({ id: 2, role: 'scrum_master', is_admin: false });
    renderSprintBoard();
    // Espera que as sprints carreguem, senão o nome sugerido ainda é "Sprint 1"
    await screen.findByText('Active');
    fireEvent.click(screen.getByRole('button', { name: /New sprint/i }));
    expect(screen.getByDisplayValue('Sprint 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create sprint' }));
    await waitFor(() => expect(screen.getByText('Planned')).toBeInTheDocument());
  });

  test('Cenário 6: o Scrum Master cria uma story nova diretamente na sprint', async () => {
    asUser({ id: 2, role: 'scrum_master', is_admin: false });
    renderSprintBoard();
    await screen.findByText('Active');
    fireEvent.click(screen.getByRole('button', { name: /New story/i }));
    // Só aparecem pedidos aprovados da equipa
    expect(await screen.findByRole('option', { name: 'Dark mode' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Old idea' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/export the report/i), { target: { value: 'to pick a theme' } });
    fireEvent.change(screen.getByLabelText('Points'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Add to'), { target: { value: 'sprint' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create story' }));

    await waitFor(() =>
      expect(within(screen.getByLabelText('To do')).getByText('I want to pick a theme')).toBeInTheDocument()
    );
    const body = JSON.parse(global.fetch.mock.calls.find(([url, o]) => url.endsWith('/user-stories/') && o?.method === 'POST')[1].body);
    expect(body).toEqual({ feature_request: 5, role: 'user', goal: 'to pick a theme', story_points: 3, sprint: 7 });
  });

  test('Cenário 7: o developer não vê o botão de nova story', async () => {
    asUser({ id: 3, role: 'developer', is_admin: false });
    renderSprintBoard();
    await screen.findByText('Active');
    expect(screen.queryByRole('button', { name: /New story/i })).not.toBeInTheDocument();
  });
});
