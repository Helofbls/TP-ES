import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import ReleaseForms from './ReleaseForms';
import { useAuth } from '../../context/AuthContext';

jest.mock('../../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

global.fetch = jest.fn();

const MOCK_FEATURES = [
  { id: 1, title: 'Dark mode', status: 'approved' },
  { id: 2, title: 'Slack integration', status: 'approved' },
  { id: 3, title: 'Pedido ainda por aprovar', status: 'new' },
];

describe('Testes do Ecrã ReleaseForms', () => {
  beforeEach(() => {
    fetch.mockReset();
    useAuth.mockReturnValue({
      token: 'fake-jwt-token',
      user: { full_name: 'Ana Silva', role: 'product_owner', is_admin: false },
    });

    fetch.mockImplementation((url, options = {}) => {
      if (url.endsWith('/requests/') && (!options.method || options.method === 'GET')) {
        return Promise.resolve({
          ok: true,
          json: async () => MOCK_FEATURES,
        });
      }
      if (url.endsWith('/releases/') && options.method === 'POST') {
        const body = JSON.parse(options.body);
        return Promise.resolve({
          ok: true,
          json: async () => ({ id: 10, ...body }),
        });
      }
      if (url.endsWith('/milestones/') && options.method === 'POST') {
        const body = JSON.parse(options.body);
        return Promise.resolve({
          ok: true,
          json: async () => ({ id: 20, ...body }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({}),
      });
    });
  });

  test('Cenário 1: Valida campos obrigatórios e bloqueia datas passadas na criação de uma release', async () => {
    render(<ReleaseForms />);
    await screen.findAllByLabelText('Dark mode');

    const saveReleaseBtn = screen.getAllByRole('button', { name: 'Save' })[0];

    fireEvent.click(saveReleaseBtn);
    expect(screen.getByText('Please fill in all required fields.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Name \*/i), { target: { value: 'Release Antiga' } });
    fireEvent.change(screen.getByLabelText(/Version \*/i), { target: { value: '0.9.0' } });
    fireEvent.change(screen.getByLabelText(/Planned date \*/i), { target: { value: '2020-01-01' } });

    fireEvent.click(saveReleaseBtn);

    expect(screen.getByText('The release date cannot be earlier than today.')).toBeInTheDocument();
    expect(screen.getByText('Saving is blocked.')).toBeInTheDocument();
  });

  test('Cenário 2: Cria uma nova release com funcionalidades associadas com sucesso', async () => {
    render(<ReleaseForms />);

    const darkModeCheckboxes = await screen.findAllByLabelText('Dark mode');
    fireEvent.click(darkModeCheckboxes[0]);

    fireEvent.change(screen.getByLabelText(/Name \*/i), { target: { value: 'Autumn Release' } });
    fireEvent.change(screen.getByLabelText(/Version \*/i), { target: { value: '1.2.0' } });
    fireEvent.change(screen.getByLabelText(/Planned date \*/i), { target: { value: '2028-05-10' } });
    fireEvent.change(screen.getAllByLabelText('Description')[0], {
      target: { value: 'Inclui tema escuro' },
    });

    const saveReleaseBtn = screen.getAllByRole('button', { name: 'Save' })[0];
    fireEvent.click(saveReleaseBtn);

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        'http://localhost:8000/api/releases/',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            name: 'Autumn Release',
            version: '1.2.0',
            planned_date: '2028-05-10',
            description: 'Inclui tema escuro',
            features: [1],
          }),
        })
      );
    });

    expect(
      await screen.findByText('Release "Autumn Release" (1.2.0) created for 10/05/2028.')
    ).toBeInTheDocument();
  });

  test('Cenário 3: Avisa quando a data do milestone é fim de semana e guarda ao clicar em Keep', async () => {
    render(<ReleaseForms />);

    await screen.findAllByLabelText('Slack integration');

    fireEvent.change(screen.getByLabelText(/Title \*/i), { target: { value: 'Beta Freeze' } });
    fireEvent.change(screen.getByLabelText(/Target date \*/i), { target: { value: '2028-05-13' } });

    expect(screen.getByText('Beta Freeze')).toBeInTheDocument();
    expect(screen.getByText('13/05/2028')).toBeInTheDocument();

    const saveMilestoneBtn = screen.getAllByRole('button', { name: 'Save' })[1];
    fireEvent.click(saveMilestoneBtn);

    expect(screen.getByText('Selected date is a weekend.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        'http://localhost:8000/api/milestones/',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            title: 'Beta Freeze',
            target_date: '2028-05-13',
            description: '',
            features: [],
          }),
        })
      );
    });

    expect(
      await screen.findByText('Milestone "Beta Freeze" added for 13/05/2028.')
    ).toBeInTheDocument();
  });
});