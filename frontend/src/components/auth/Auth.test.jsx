import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import Login from './Login';
import Register from './Register';
import { useAuth } from '../../context/AuthContext';

jest.mock('../../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

describe('Testes de Autenticação (Login e Registo)', () => {
  const mockLogin = jest.fn();
  const mockRegister = jest.fn();

  beforeEach(() => {
    mockLogin.mockClear();
    mockRegister.mockClear();
    useAuth.mockReturnValue({
      login: mockLogin,
      register: mockRegister,
    });
  });

  test('Cenário 1: Ecrã de Login submete email, password e keepSignedIn', async () => {
    mockLogin.mockResolvedValueOnce({ email: 'maria@company.com' });

    render(<Login onSwitchToRegister={jest.fn()} />);

    fireEvent.change(screen.getByLabelText(/Email/i), {
      target: { value: 'maria@company.com' },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: 'Password123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Sign in$/i }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('maria@company.com', 'Password123!', false);
    });
  });

  test('Cenário 2: Ecrã de Login exibe erro quando as credenciais falham', async () => {
    mockLogin.mockRejectedValueOnce(new Error('Email ou password incorretos.'));

    render(<Login onSwitchToRegister={jest.fn()} />);

    fireEvent.change(screen.getByLabelText(/Email/i), {
      target: { value: 'errado@company.com' },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: '12345678' },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Sign in$/i }));

    expect(await screen.findByText('Email ou password incorretos.')).toBeInTheDocument();
  });

  test('Cenário 3: Ecrã de Registo cria conta e executa login automático', async () => {
    mockRegister.mockResolvedValueOnce({ id: 2 });
    mockLogin.mockResolvedValueOnce({ id: 2 });

    render(<Register onSwitchToLogin={jest.fn()} />);

    fireEvent.change(screen.getByLabelText(/Full name/i), {
      target: { value: 'Rui Pereira' },
    });
    fireEvent.change(screen.getByLabelText(/Email/i), {
      target: { value: 'rui@company.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'PasswordForte123!' },
    });
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'PasswordForte123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Create account/i }));

    await waitFor(() => {
      expect(mockRegister).toHaveBeenCalledWith(
        'Rui Pereira',
        'rui@company.com',
        'PasswordForte123!',
        'PasswordForte123!'
      );
      expect(mockLogin).toHaveBeenCalledWith('rui@company.com', 'PasswordForte123!', false);
    });
  });

  test('Cenário 4: Ecrã de Registo não envia quando as passwords não coincidem', async () => {
    render(<Register onSwitchToLogin={jest.fn()} />);

    fireEvent.change(screen.getByLabelText(/Full name/i), {
      target: { value: 'Rui Pereira' },
    });
    fireEvent.change(screen.getByLabelText(/Email/i), {
      target: { value: 'rui@company.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'PasswordForte123!' },
    });
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'OutraPassword123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Create account/i }));

    expect(await screen.findAllByText('Passwords do not match.')).not.toHaveLength(0);
    expect(mockRegister).not.toHaveBeenCalled();
    expect(mockLogin).not.toHaveBeenCalled();
  });
});
