import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import AdminUsersPage from './AdminUsersPage';
import { useAuth } from '../../context/AuthContext';

jest.mock('../../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

global.fetch = jest.fn();

const mockUsersList = [
  {
    id: 1,
    full_name: 'Admin Roadly',
    email: 'admin@roadly.com',
    role: 'product_owner',
    is_active: true,
    is_staff: true,
  },
  {
    id: 2,
    full_name: 'Diogo Ferreira',
    email: 'diogo@company.com',
    role: 'developer',
    is_active: true,
    is_staff: false,
  },
];

describe('Testes do Ecrã P22 - AdminUsersPage', () => {
  beforeEach(() => {
    fetch.mockClear();
    useAuth.mockReturnValue({
      token: 'admin-jwt-token',
      user: { id: 1, full_name: 'Admin Roadly', is_admin: true },
    });
  });

  test('Cenário 1: Carrega e lista os utilizadores vindos da API', async () => {
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => mockUsersList,
    });

    render(<AdminUsersPage />);

    expect(await screen.findByText('Diogo Ferreira')).toBeInTheDocument();
    expect(screen.getByText('diogo@company.com')).toBeInTheDocument();
    expect(screen.getByText('Showing 2 of 2')).toBeInTheDocument();
  });

  test('Cenário 2: Filtra utilizadores pelo campo de pesquisa', async () => {
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => mockUsersList,
    });

    render(<AdminUsersPage />);
    await screen.findByText('Diogo Ferreira');

    fireEvent.change(screen.getByPlaceholderText(/Search by name or email/i), {
      target: { value: 'Diogo' },
    });

    expect(screen.getByText('Diogo Ferreira')).toBeInTheDocument();
    expect(screen.queryByText('Admin Roadly')).not.toBeInTheDocument();
    expect(screen.getByText('Showing 1 of 2')).toBeInTheDocument();
  });

  test('Cenário 3: Desativar conta envia PATCH e mostra toast de confirmação', async () => {
    fetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => mockUsersList,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ...mockUsersList[1], is_active: false }),
      });

    render(<AdminUsersPage />);
    await screen.findByText('Diogo Ferreira');

    const toggleSwitch = screen.getByLabelText('Toggle active status for Diogo Ferreira');
    fireEvent.click(toggleSwitch);

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        'http://localhost:8000/api/users/2/',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ is_active: false }),
        })
      );
    });

    expect(await screen.findByText('Conta desativada')).toBeInTheDocument();
  });
  });