import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import FeatureRequestForm from './FeatureRequestForm';
import { useAuth } from '../context/AuthContext';

jest.mock('../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

global.fetch = jest.fn();
global.alert = jest.fn();

describe('Testes do Ecrã FeatureRequestForm', () => {
  beforeEach(() => {
    fetch.mockClear();
    alert.mockClear();
    useAuth.mockReturnValue({
      token: 'fake-jwt-token',
      user: { full_name: 'Carla Matos', role: 'customer', is_admin: false },
    });
  });

  test('Cenário 1: O ecrã carrega com os elementos principais', () => {
    render(<FeatureRequestForm />);
    expect(screen.getByText('New feature request')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Submit request/i })).toBeInTheDocument();
  });

  test('Cenário 2: O formulário envia os dados com o token JWT para o Django', async () => {
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: 1, title: 'Exportar para PDF' }),
    });

    render(<FeatureRequestForm />);

    fireEvent.change(screen.getByPlaceholderText(/Short, descriptive title/i), {
      target: { id: 'title', value: 'Exportar para PDF' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Describe your feature here/i), {
      target: { id: 'description', value: 'Necessário para todos' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Submit request/i }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        'http://localhost:8000/api/requests/',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer fake-jwt-token',
          }),
        })
      );
    });
  });
});