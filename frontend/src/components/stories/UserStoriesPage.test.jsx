import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import UserStoriesPage from './UserStoriesPage';
import { useAuth } from '../../context/AuthContext';

jest.mock('../../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

const REQUESTS = [
  { id: 5, title: 'Export reports to PDF', status: 'approved' },
  { id: 6, title: 'Old idea', status: 'new' },
];

const STORY = {
  id: 12,
  code: 'US-12',
  feature_request: 5,
  feature_request_title: 'Export reports to PDF',
  role: 'manager',
  goal: 'to export a report as PDF',
  benefit: 'I can share it',
  status: 'in_progress',
  status_label: 'In progress',
  story_points: 5,
  is_suggested: false,
  criteria: [
    { id: 1, text: 'Given a report, when I export, then a PDF downloads.', is_met: true },
    { id: 2, text: 'Charts appear in the PDF.', is_met: false },
  ],
  release: { id: 1, name: 'Spring release', version: '1.2.0' },
};

const SUGGESTED = {
  ...STORY,
  id: 13,
  code: 'US-13',
  role: 'manager',
  goal: 'to filter the data in "Export reports to PDF"',
  benefit: 'I see only what matters to me',
  status: 'todo',
  status_label: 'To do',
  story_points: null,
  is_suggested: true,
  criteria: [{ id: 3, text: 'Given filters are applied, then only matching data is included.', is_met: false }],
};

const jsonResponse = (data, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => data });

// Simula a API: responde conforme o endereço e o método do pedido
const mockApi = () => {
  global.fetch = jest.fn((url, options = {}) => {
    const method = options.method || 'GET';
    if (url.endsWith('/user-stories/suggest/')) return jsonResponse([SUGGESTED], 201);
    if (url.endsWith('/user-stories/') && method === 'POST') {
      const body = JSON.parse(options.body);
      return jsonResponse({ ...STORY, ...body, id: 14, code: 'US-14', criteria: body.criteria.map((c, i) => ({ id: 20 + i, ...c })) }, 201);
    }
    if (url.includes('/user-stories/12/criteria/2/')) {
      return jsonResponse({ ...STORY, criteria: STORY.criteria.map((c) => ({ ...c, is_met: true })) });
    }
    if (url.endsWith('/user-stories/12/') && method === 'PATCH') {
      const body = JSON.parse(options.body);
      return jsonResponse({ ...STORY, ...body, status_label: 'Done' });
    }
    if (url.includes('/user-stories/?request=5')) return jsonResponse([STORY]);
    if (url.endsWith('/requests/')) return jsonResponse(REQUESTS);
    return jsonResponse({});
  });
};

const asUser = (user) => useAuth.mockReturnValue({ token: 'abc', user });

describe('User stories (P11)', () => {
  beforeEach(() => mockApi());

  test('Cenário 1: um cliente não vê as user stories', () => {
    asUser({ id: 30, role: 'customer', is_admin: false });
    render(<UserStoriesPage />);

    expect(screen.getByText(/only available to the product team/i)).toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('Cenário 2: mostra as stories do pedido aprovado e a rastreabilidade', async () => {
    asUser({ id: 31, role: 'product_owner', is_admin: false });
    render(<UserStoriesPage />);

    // Só pedidos aprovados aparecem na lista
    expect(await screen.findByRole('option', { name: 'Export reports to PDF' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Old idea' })).not.toBeInTheDocument();

    fireEvent.click(await screen.findByText(/As a manager, I want to export a report as PDF/));
    expect(screen.getByText('Spring release (v1.2.0)')).toBeInTheDocument();
    expect(screen.getByText(/1 of 2 met/)).toBeInTheDocument();
  });

  test('Cenário 3: "Suggest stories" acrescenta rascunhos marcados como sugeridos', async () => {
    asUser({ id: 31, role: 'product_owner', is_admin: false });
    render(<UserStoriesPage />);
    await screen.findByText(/As a manager, I want to export a report as PDF/);

    fireEvent.click(screen.getByRole('button', { name: /Suggest stories/ }));

    expect(await screen.findByText('US-13')).toBeInTheDocument();
    expect(screen.getByText('Suggested')).toBeInTheDocument();
    expect(screen.getByText(/1 suggested stories added/)).toBeInTheDocument();
  });

  test('Cenário 4: Product Owner cria uma story à mão com um critério', async () => {
    asUser({ id: 31, role: 'product_owner', is_admin: false });
    render(<UserStoriesPage />);
    await screen.findByText(/As a manager, I want to export a report as PDF/);

    fireEvent.click(screen.getByRole('button', { name: /Add story manually/ }));
    fireEvent.change(screen.getByLabelText(/As a/), { target: { value: 'manager' } });
    fireEvent.change(screen.getByLabelText(/I want/), { target: { value: 'to choose the page size' } });
    fireEvent.change(screen.getByLabelText('New acceptance criterion'), { target: { value: 'Given A4, then it prints on A4.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save story' }));

    expect(await screen.findByText('US-14 saved.')).toBeInTheDocument();
    const postCall = global.fetch.mock.calls.find(
      ([url, options]) => url.endsWith('/user-stories/') && options?.method === 'POST'
    );
    expect(JSON.parse(postCall[1].body)).toMatchObject({
      feature_request: 5,
      role: 'manager',
      goal: 'to choose the page size',
      criteria: [{ text: 'Given A4, then it prints on A4.', is_met: false }],
    });
  });

  test('Cenário 5: um developer só muda o estado, e isso guarda logo', async () => {
    asUser({ id: 32, role: 'developer', is_admin: false });
    render(<UserStoriesPage />);

    fireEvent.click(await screen.findByText(/As a manager, I want to export a report as PDF/));
    expect(screen.getByLabelText(/I want/)).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Save story' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Suggest stories/ })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'done' } });

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        'http://localhost:8000/api/user-stories/12/',
        expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ status: 'done' }) })
      )
    );
  });

  test('Cenário 6: um developer marca um critério como cumprido', async () => {
    asUser({ id: 32, role: 'developer', is_admin: false });
    render(<UserStoriesPage />);

    fireEvent.click(await screen.findByText(/As a manager, I want to export a report as PDF/));
    fireEvent.click(screen.getByLabelText('Criterion 2 met'));

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        'http://localhost:8000/api/user-stories/12/criteria/2/',
        expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ is_met: true }) })
      )
    );
  });
});
