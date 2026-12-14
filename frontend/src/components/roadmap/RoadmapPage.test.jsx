import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import RoadmapPage from './RoadmapPage';
import { useAuth } from '../../context/AuthContext';

jest.mock('../../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

// A vista de dependências tem os seus próprios pedidos e testes; aqui fica de fora
jest.mock('./DependenciesView', () => () => null);

const EXPORT_PDF = { id: 5, title: 'Export reports to PDF', status: 'approved', status_label: 'Approved' };
const DARK_MODE = { id: 6, title: 'Dark mode', status: 'completed', status_label: 'Completed' };
const KEYBOARD = { id: 7, title: 'Keyboard shortcuts', status: 'approved', status_label: 'Approved' };

const RELEASE = {
  id: 1,
  name: 'Spring release',
  version: '1.2.0',
  description: '',
  team: 3,
  team_name: 'Team A',
  start_date: '2026-12-01',
  target_date: '2027-02-28',
  status: 'in_progress',
  status_label: 'In progress',
  features: [EXPORT_PDF, DARK_MODE],
  progress: 50,
  health: 'on_track',
  created_at: '2026-11-01T10:00:00Z',
};

const MILESTONE = {
  id: 9,
  title: 'Beta launch',
  description: '',
  target_date: '2027-01-15',
  release: 1,
  release_name: 'Spring release',
  features: [EXPORT_PDF],
  created_at: '2026-11-01T10:00:00Z',
};

const jsonResponse = (data, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => data });

// Simula a API: responde conforme o endereço e o método do pedido
const mockApi = ({ saveResponse } = {}) => {
  global.fetch = jest.fn((url, options = {}) => {
    if (url.endsWith('/releases/1/') && options.method === 'PATCH') {
      return saveResponse || jsonResponse({ ...RELEASE, name: 'Autumn release', version: '1.3.0' });
    }
    if (url.endsWith('/releases/')) return jsonResponse([RELEASE]);
    if (url.endsWith('/milestones/')) return jsonResponse([MILESTONE]);
    if (url.endsWith('/teams/')) return jsonResponse([{ id: 3, name: 'Team A', members: [] }]);
    if (url.endsWith('/requests/')) return jsonResponse([EXPORT_PDF, DARK_MODE, KEYBOARD, { id: 8, title: 'Old idea', status: 'new' }]);
    return jsonResponse({});
  });
};

const asUser = (user) => useAuth.mockReturnValue({ token: 'abc', user });

// A página abre na vista "Dependencies"; a timeline e a lista estão atrás destes botões
const goToView = (name) => fireEvent.click(screen.getByRole('button', { name }));

const renderTimeline = (props = {}) => {
  render(<RoadmapPage {...props} />);
  goToView('Timeline');
};

// Abre o formulário de edição da release (a criação é feita noutro ecrã, P16)
const openEditForm = async () => {
  goToView('Timeline');
  fireEvent.click(await screen.findByRole('button', { name: 'Release Spring release' }));
  fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
};

describe('Roadmap (P10)', () => {
  test('Abre na vista de dependências por defeito', async () => {
    mockApi();
    asUser({ id: 20, role: 'customer', is_admin: false });

    render(<RoadmapPage />);

    expect(screen.getByRole('button', { name: 'Dependencies' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Product roadmap')).not.toBeInTheDocument();
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
  });

  test('Cenário 1: cliente vê releases e milestones, sem botões de planeamento', async () => {
    mockApi();
    asUser({ id: 20, role: 'customer', is_admin: false });

    renderTimeline();

    expect(await screen.findByRole('button', { name: 'Release Spring release' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Milestone Beta launch' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Release$/ })).not.toBeInTheDocument();
  });

  test('Cenário 2: escolher uma release mostra o progresso e a saúde', async () => {
    mockApi();
    asUser({ id: 20, role: 'customer', is_admin: false });

    renderTimeline();
    fireEvent.click(await screen.findByRole('button', { name: 'Release Spring release' }));

    expect(screen.getByText('1 of 2 requests completed')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Spring release' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit/i })).not.toBeInTheDocument();
  });

  test('Cenário 3: o botão Release abre o ecrã de criação', async () => {
    mockApi();
    asUser({ id: 21, role: 'product_owner', is_admin: false });
    const onNavigate = jest.fn();

    renderTimeline({ onNavigate });
    fireEvent.click(await screen.findByRole('button', { name: /Release$/ }));

    expect(onNavigate).toHaveBeenCalledWith('releases');
  });

  test('Cenário 3b: Product Owner edita uma release e junta um pedido aprovado', async () => {
    mockApi();
    asUser({ id: 21, role: 'product_owner', is_admin: false });

    render(<RoadmapPage />);
    await openEditForm();

    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: 'Autumn release' } });
    fireEvent.change(screen.getByLabelText(/Version/), { target: { value: '1.3.0' } });
    fireEvent.change(screen.getByLabelText(/Planned date/), { target: { value: '2027-06-30' } });

    // Os pedidos "New" não podem entrar no roadmap
    fireEvent.click(await screen.findByLabelText(/Keyboard shortcuts/));
    expect(screen.queryByText('Old idea')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Release "Autumn release" saved.')).toBeInTheDocument();
    const patchCall = global.fetch.mock.calls.find(([, options]) => options?.method === 'PATCH');
    expect(JSON.parse(patchCall[1].body)).toMatchObject({
      name: 'Autumn release',
      version: '1.3.0',
      target_date: '2027-06-30',
      feature_ids: [5, 6, 7],
    });
  });

  test('Cenário 4: erro do backend aparece no formulário', async () => {
    mockApi({ saveResponse: jsonResponse({ target_date: ['A data não pode estar no passado.'] }, 400) });
    asUser({ id: 21, role: 'product_owner', is_admin: false });

    render(<RoadmapPage />);
    await openEditForm();
    fireEvent.change(screen.getByLabelText(/Planned date/), { target: { value: '2020-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('A data não pode estar no passado.')).toBeInTheDocument();
    // O formulário continua aberto para corrigir
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  test('Cenário 5: vista em lista mostra o estado e a saúde de cada release', async () => {
    mockApi();
    asUser({ id: 20, role: 'customer', is_admin: false });

    render(<RoadmapPage />);
    goToView('Release list');

    // O cabeçalho "Dates" só existe na vista em lista
    await waitFor(() => expect(screen.getByText('Dates')).toBeInTheDocument());
    expect(screen.getAllByText('On track').length).toBeGreaterThan(0);
  });

  test('Cenário 6: a barra mostra as datas e a escala pode mudar para semanas', async () => {
    mockApi();
    asUser({ id: 20, role: 'customer', is_admin: false });

    renderTimeline();
    const bar = await screen.findByRole('button', { name: 'Release Spring release' });
    // A barra mostra as datas de início e fim, não a percentagem
    expect(bar).toHaveTextContent('01 Dec');
    expect(bar).toHaveTextContent('28 Feb');
    expect(bar).not.toHaveTextContent('%');

    const weeks = screen.getByRole('button', { name: 'Weeks' });
    fireEvent.click(weeks);
    expect(weeks).toHaveAttribute('aria-pressed', 'true');
  });
});
