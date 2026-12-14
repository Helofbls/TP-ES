import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import DashboardPage from './DashboardPage';
import { useAuth } from '../../context/AuthContext';

jest.mock('../../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

// O mesmo objeto em todos os renders: o componente tem `auth` nas dependências do useEffect
const AUTH = { token: 'abc' };

const ANALYTICS = {
  members: [{ id: 5, full_name: 'Ana Silva' }],
  inbound: {
    total: 12,
    series: [
      { label: 'W1', date: '2026-11-02', count: 4 },
      { label: 'W2', date: '2026-11-09', count: 8 },
    ],
  },
  quality: {
    approved_count: 3,
    rejected_count: 1,
    approved_pct: 75,
    rejected_pct: 25,
    approved_requests: [
      { id: 1, title: 'Dark mode', category_label: 'UI / UX', author_name: 'Rita', created_at: '2026-11-03', status_label: 'Approved' },
    ],
    rejected_requests: [
      { id: 2, title: 'Export to fax', category_label: 'Other', author_name: 'Rui', created_at: '2026-11-05', status_label: 'Rejected' },
    ],
  },
  flow: {
    avg_cycle_time_days: 6,
    by_task_type: [
      {
        key: 'feature',
        label: 'New Feature',
        count: 2,
        avg_days: 20,
        avg_business_days: 16,
        state_breakdown: [
          { state: 'In progress', days: 12, business_days: 9, pct: 60 },
          { state: 'In review', days: 8, business_days: 7, pct: 40 },
        ],
      },
      { key: 'bug', label: 'Bug / Error', count: 1, avg_days: 9, avg_business_days: 7, state_breakdown: [] },
    ],
    tasks: [{ id: 1, code: 'US-1', title: 'Login', task_type: 'feature', cycle_days: 5, is_outlier: false }],
  },
};

const mockApi = (response) => {
  global.fetch = jest.fn(() => Promise.resolve(response));
};

const okResponse = () => ({ ok: true, status: 200, json: async () => ANALYTICS });

describe('Dashboards & analytics (P17)', () => {
  beforeEach(() => {
    useAuth.mockReturnValue(AUTH);
    mockApi(okResponse());
  });

  test('Inbound: mostra o total e o ponto selecionado que vêm da API', async () => {
    const { container } = render(<DashboardPage />);

    expect(await screen.findByText('Total: 12')).toBeInTheDocument();
    expect(screen.getByText('W1:')).toBeInTheDocument();

    // Clicar no segundo ponto do gráfico seleciona a semana W2
    const points = container.querySelectorAll('g.cursor-pointer');
    expect(points).toHaveLength(2);
    fireEvent.click(points[1]);
    expect(screen.getByText('W2:')).toBeInTheDocument();
  });

  test('envia o token e volta a pedir os dados quando se muda o período', async () => {
    render(<DashboardPage />);
    await screen.findByText('Total: 12');

    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('period=last_quarter&member=everyone'),
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer abc' }) })
    );

    fireEvent.change(screen.getByDisplayValue('Last quarter'), { target: { value: 'last_month' } });

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('period=last_month'), expect.anything())
    );
  });

  test('o filtro de membro usa os membros devolvidos pela API', async () => {
    render(<DashboardPage />);
    expect(await screen.findByRole('option', { name: 'Ana Silva' })).toBeInTheDocument();

    fireEvent.change(screen.getByDisplayValue('Everyone'), { target: { value: '5' } });

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('member=5'), expect.anything())
    );
  });

  test('Requirements quality: mostra aprovados/rejeitados e lista os pedidos de uma fatia', async () => {
    render(<DashboardPage />);
    await screen.findByText('Total: 12');

    fireEvent.click(screen.getByRole('button', { name: 'Requirements quality' }));

    expect(await screen.findByText('3 (75%)')).toBeInTheDocument();
    expect(screen.getByText('1 (25%)')).toBeInTheDocument();
    expect(screen.queryByText('Dark mode')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Approved/ }));
    expect(await screen.findByText('Dark mode')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close list' }));
    expect(screen.queryByText('Dark mode')).not.toBeInTheDocument();
  });

  test('Flow: mostra o lead time por tipo e alterna entre dias úteis e dias corridos', async () => {
    render(<DashboardPage />);
    await screen.findByText('Total: 12');

    fireEvent.click(screen.getByRole('button', { name: 'Flow (lead / cycle time)' }));

    // Por defeito exclui fins de semana e feriados
    expect(await screen.findByText('16 d')).toBeInTheDocument();
    expect(screen.getByText('7 d')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Exclude weekends and holidays/i));
    expect(screen.getByText('20 d')).toBeInTheDocument();
    expect(screen.getByText('9 d')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /New Feature/ }));
    expect(screen.getByText(/time split across states/i)).toBeInTheDocument();
    expect(screen.getByText('In review')).toBeInTheDocument();
  });

  test('se a API responder com erro, mostra o estado vazio e regista o erro', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockApi({ ok: false, status: 500, json: async () => ({}) });

    render(<DashboardPage />);

    expect(await screen.findByText('No feature requests found for this period/member.')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith('Erro na resposta da API:', 500);
    spy.mockRestore();
  });

  test('se o pedido falhar (rede), a página não rebenta', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = jest.fn(() => Promise.reject(new Error('network down')));

    render(<DashboardPage />);

    expect(await screen.findByText('No feature requests found for this period/member.')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith('Erro ao carregar dashboard:', expect.any(Error));
    spy.mockRestore();
  });
});
