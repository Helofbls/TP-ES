import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import ImpedimentsPage from './ImpedimentsPage';
import { useAuth } from '../../context/AuthContext';

jest.mock('../../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

global.fetch = jest.fn();

const now = Date.now();
const ago = (minutes) => new Date(now - minutes * 60000).toISOString();

const makeItems = () => [
  { id: 1, kind: 'blocker', text: 'Export reports to PDF was marked Blocked by Diogo F.', is_read: false, created_at: ago(2), feature_request: 11, team: 1 },
  { id: 3, kind: 'mention', text: 'Diogo F. mentioned you: “@Rui can you unblock the licence?”', is_read: false, created_at: ago(60), feature_request: 11, team: null },
  { id: 4, kind: 'status', text: 'Dark mode moved to In review', is_read: true, created_at: ago(180), feature_request: 12, team: null },
];

const ALERTS = {
  notify_impediments: true, inapp_enabled: true, email_enabled: true,
  slack_connected: true, slack_channel: '#team-a-blockers', teams_connected: false,
};

const json = (data, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(data) });

const mockApi = (extra = () => null, items = makeItems()) => {
  fetch.mockImplementation((url, options = {}) => {
    const custom = extra(url, options);
    if (custom) return custom;
    if (url.endsWith('/notifications/')) return json(items);
    if (url.endsWith('/notification-preferences/alerts/') && !options.method) return json(ALERTS);
    return json({}, false);
  });
};

describe('Testes do Ecrã P24 - ImpedimentsPage', () => {
  beforeEach(() => {
    fetch.mockReset();
    useAuth.mockReturnValue({ token: 'jwt', user: { id: 1, full_name: 'Rui Pereira' } });
    mockApi();
  });

  test('mostra as notificações, o contador de por ler e o de impedimentos', async () => {
    render(<ImpedimentsPage />);

    expect(await screen.findByText(/export reports to pdf was marked blocked/i)).toBeInTheDocument();
    expect(screen.getByTestId('unread-chip')).toHaveTextContent('2 unread');
    expect(screen.getByTestId('blocker-count')).toHaveTextContent('1');
    expect(screen.getByText('⚠ Blocker')).toBeInTheDocument();
  });

  test('o separador Impediments só mostra bloqueios', async () => {
    render(<ImpedimentsPage />);
    await screen.findByText(/export reports to pdf/i);

    fireEvent.click(screen.getByRole('tab', { name: /impediments/i }));

    expect(screen.getByText(/export reports to pdf/i)).toBeInTheDocument();
    expect(screen.queryByText(/dark mode moved/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/mentioned you/i)).not.toBeInTheDocument();
  });

  test('sem impedimentos mostra a mensagem de tudo em dia', async () => {
    mockApi(() => null, [makeItems()[2]]);
    render(<ImpedimentsPage />);
    await screen.findByText(/dark mode moved/i);

    fireEvent.click(screen.getByRole('tab', { name: /impediments/i }));

    expect(screen.getByText(/you’re all caught up/i)).toBeInTheDocument();
  });

  test('clicar numa notificação marca-a como lida no servidor', async () => {
    mockApi((url, options) => (url.endsWith('/notifications/3/read/') && options.method === 'POST' ? json({}) : null));
    render(<ImpedimentsPage />);

    fireEvent.click(await screen.findByText(/mentioned you/i));

    await waitFor(() => expect(screen.getByTestId('unread-chip')).toHaveTextContent('1 unread'));
    expect(fetch.mock.calls.some(([url, o]) => url.endsWith('/notifications/3/read/') && o.method === 'POST')).toBe(true);
  });

  test('Mark all as read limpa os por ler', async () => {
    mockApi((url, options) => (url.endsWith('/notifications/mark-all-read/') && options.method === 'POST' ? json({ updated: 2 }) : null));
    render(<ImpedimentsPage />);
    await screen.findByText(/export reports to pdf/i);

    fireEvent.click(screen.getByRole('button', { name: /mark all as read/i }));

    await waitFor(() => expect(screen.getByTestId('unread-chip')).toHaveTextContent('0 unread'));
    expect(screen.getByTestId('blocker-count')).toHaveTextContent('0');
  });

  test('Simulate new blocker cria o impedimento, recarrega a lista e mostra o envio', async () => {
    let listCalls = 0;
    mockApi((url, options) => {
      if (url.endsWith('/impediments/') && options.method === 'POST') {
        return json({ id: 5, feature_request: 12, title: 'Offline mode', delivery: 'Sent to Slack #team-a-blockers. Email sent.' });
      }
      if (url.endsWith('/notifications/')) {
        listCalls += 1;
        const extra = listCalls > 1
          ? [{ id: 9, kind: 'blocker', text: 'Offline mode was marked Blocked by Rui Pereira', is_read: false, created_at: ago(0), feature_request: 12, team: 1 }]
          : [];
        return json([...extra, ...makeItems()]);
      }
      return null;
    });
    render(<ImpedimentsPage />);
    await screen.findByText(/export reports to pdf/i);

    fireEvent.click(screen.getByRole('button', { name: /simulate new blocker/i }));

    expect(await screen.findByText(/offline mode was marked blocked by rui pereira/i)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Sent to Slack #team-a-blockers. Email sent.');
    expect(screen.getByTestId('blocker-count')).toHaveTextContent('2');
  });

  test('mostra o erro quando já não há pedidos para bloquear', async () => {
    mockApi((url, options) =>
      url.endsWith('/impediments/') && options.method === 'POST'
        ? json({ detail: 'There is no active request left to mark as blocked.' }, false)
        : null,
    );
    render(<ImpedimentsPage />);
    await screen.findByText(/export reports to pdf/i);

    fireEvent.click(screen.getByRole('button', { name: /simulate new blocker/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/no active request left/i);
  });

  test('os interruptores de alerta guardam logo e voltam atrás se falhar', async () => {
    let patched = null;
    mockApi((url, options) => {
      if (url.endsWith('/notification-preferences/alerts/') && options.method === 'PATCH') {
        patched = JSON.parse(options.body);
        return json({ ...ALERTS, inapp_enabled: false });
      }
      return null;
    });
    render(<ImpedimentsPage />);

    const bell = await screen.findByRole('switch', { name: /in-app/i });
    expect(bell).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(bell);

    await waitFor(() => expect(bell).toHaveAttribute('aria-checked', 'false'));
    expect(patched).toEqual({ inapp_enabled: false });

    mockApi((url, options) => (options.method === 'PATCH' ? json({}, false) : null));
    const email = screen.getByRole('switch', { name: /^email$/i });
    fireEvent.click(email);
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not save your alert settings/i);
    expect(email).toHaveAttribute('aria-checked', 'true');
  });

  test('Slack ligado mostra o canal e guarda-o ao sair do campo', async () => {
    let patched = null;
    mockApi((url, options) => {
      if (url.endsWith('/notification-preferences/alerts/') && options.method === 'PATCH') {
        patched = JSON.parse(options.body);
        return json({ ...ALERTS, slack_channel: '#blockers' });
      }
      return null;
    });
    render(<ImpedimentsPage />);

    const channel = await screen.findByLabelText('Channel');
    expect(channel).toHaveValue('#team-a-blockers');
    fireEvent.change(channel, { target: { value: '#blockers' } });
    fireEvent.blur(channel);

    await waitFor(() => expect(patched).toEqual({ slack_channel: '#blockers' }));
  });

  test('desligar o Slack esconde o canal e ligar o Teams guarda', async () => {
    const bodies = [];
    mockApi((url, options) => {
      if (url.endsWith('/notification-preferences/alerts/') && options.method === 'PATCH') {
        const body = JSON.parse(options.body);
        bodies.push(body);
        return json({ ...ALERTS, ...body });
      }
      return null;
    });
    render(<ImpedimentsPage />);
    await screen.findByLabelText('Channel');

    const [slack, teams] = screen.getAllByRole('button', { name: /^(connected|connect)$/i });
    fireEvent.click(slack);
    await waitFor(() => expect(screen.queryByLabelText('Channel')).not.toBeInTheDocument());
    fireEvent.click(teams);

    await waitFor(() => expect(within(screen.getByText('Microsoft Teams').parentElement).getByRole('button')).toHaveTextContent('Connected'));
    expect(bodies).toEqual([{ slack_connected: false }, { teams_connected: true }]);
  });

  test('Open the affected task abre o pedido do último impedimento', async () => {
    const onOpenRequest = jest.fn();
    render(<ImpedimentsPage onOpenRequest={onOpenRequest} />);
    await screen.findByText(/export reports to pdf/i);

    fireEvent.click(screen.getByRole('button', { name: /open the affected task/i }));

    expect(onOpenRequest).toHaveBeenCalledWith(11);
    expect(screen.getByRole('button', { name: /see dependencies/i })).toBeDisabled();
  });

  test('mostra um erro se não conseguir carregar', async () => {
    fetch.mockImplementation(() => json({}, false));
    render(<ImpedimentsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load your notifications/i);
  });
});
