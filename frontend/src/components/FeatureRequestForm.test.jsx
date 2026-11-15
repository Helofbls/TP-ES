import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom'; 
import FeatureRequestForm from './FeatureRequestForm';

global.fetch = jest.fn();
global.alert = jest.fn();

describe('Testes do Ecrã FeatureRequestForm', () => {
  
  beforeEach(() => {
    fetch.mockClear();
    alert.mockClear();
  });

  test('Cenário 1: O ecrã carrega com os elementos principais', () => {
    render(<FeatureRequestForm />);
    
    expect(screen.getByText('New feature request')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Submit request/i })).toBeInTheDocument();
  });

  test('Cenário 2: O formulário envia os dados com sucesso para o Django', async () => {
    // Treinar o carteiro falso para devolver sucesso
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: 1, message: 'Sucesso' }),
    });

    render(<FeatureRequestForm />);
    
    // Escrever nos inputs
    const titleInput = screen.getByPlaceholderText(/Short, descriptive title/i);
    const descInput = screen.getByPlaceholderText(/Describe your feature here/i);
    
    fireEvent.change(titleInput, { target: { id: 'title', value: 'Exportar para PDF' } });
    fireEvent.change(descInput, { target: { id: 'description', value: 'Necessário para todos' } });
    
    // Clicar no botão
    const submitButton = screen.getByRole('button', { name: /Submit request/i });
    fireEvent.click(submitButton);

    // Verifica se o pedido seguiu viagem
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(1);
    });
  });
});