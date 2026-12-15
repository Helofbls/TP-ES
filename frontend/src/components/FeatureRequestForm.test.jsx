import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import FeatureRequestForm from './FeatureRequestForm';
import { useAuth } from '../context/AuthContext';

jest.mock('../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

global.fetch = jest.fn();

describe('Testes do Ecrã FeatureRequestForm (Criação e Edição)', () => {
  beforeEach(() => {
    fetch.mockReset();
    localStorage.clear();
    useAuth.mockReturnValue({
      token: 'fake-jwt-token',
      user: { full_name: 'Carla Matos', role: 'customer', is_admin: false },
    });
  });

  test('Cenário 1: Carrega em modo de criação e mostra pedidos semelhantes ao escrever título', async () => {
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => [
        { id: 10, title: 'Exportar relatórios para PDF', description: 'Formato A4', status: 'new', votes_count: 5 },
      ],
    });

    render(<FeatureRequestForm onBack={jest.fn()} onSuccess={jest.fn()} />);

    expect(screen.getByText('New feature request')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Short, descriptive title/i), {
      target: { id: 'title', value: 'Exportar PDF' },
    });

    expect(await screen.findByText('Exportar relatórios para PDF')).toBeInTheDocument();
  });

  test('Cenário 2: Envia novo pedido via POST com token JWT', async () => {
    const onSuccessMock = jest.fn();

    fetch.mockImplementation((url, options) => {
      if (!options?.method || options.method === 'GET') {
        return Promise.resolve({ ok: true, json: async () => [] });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ id: 1, title: 'Exportar para PDF' }),
      });
    });

    render(<FeatureRequestForm onBack={jest.fn()} onSuccess={onSuccessMock} />);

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
      expect(onSuccessMock).toHaveBeenCalledWith({ id: 1, title: 'Exportar para PDF' });
    });
  });

  test('Cenário 3: Abre em modo de edição com initialData e envia PATCH', async () => {
    const onSuccessMock = jest.fn();
    const existingItem = {
      id: 42,
      title: 'Título antigo',
      description: 'Descrição antiga',
      product_module: 'reports',
      category: 'feature',
      tags: 'pdf, export',
    };

    // Em edição o formulário também pede o histórico de versões
    fetch.mockImplementation(async (url) => ({
      ok: true,
      json: async () =>
        url.endsWith('/versions/') ? [] : { ...existingItem, title: 'Título atualizado' },
    }));

    render(
      <FeatureRequestForm
        initialData={existingItem}
        onBack={jest.fn()}
        onSuccess={onSuccessMock}
      />
    );

    expect(screen.getByText('Edit feature request')).toBeInTheDocument();
    const titleInput = screen.getByDisplayValue('Título antigo');

    fireEvent.change(titleInput, {
      target: { id: 'title', value: 'Título atualizado' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Save changes/i }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        'http://localhost:8000/api/requests/42/',
        expect.objectContaining({
          method: 'PATCH',
          headers: expect.objectContaining({
            Authorization: 'Bearer fake-jwt-token',
          }),
        })
      );
      expect(onSuccessMock).toHaveBeenCalled();
    });
  });
});