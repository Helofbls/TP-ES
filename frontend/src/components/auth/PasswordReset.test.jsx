import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import ForgotPassword from './ForgotPassword';
import ResetPassword from './ResetPassword';
import { useAuth } from '../../context/AuthContext';

jest.mock('../../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

describe('Recuperação de palavra-passe (P3)', () => {
  const mockRequest = jest.fn();
  const mockConfirm = jest.fn();

  beforeEach(() => {
    mockRequest.mockReset();
    mockConfirm.mockReset();
    useAuth.mockReturnValue({
      requestPasswordReset: mockRequest,
      confirmPasswordReset: mockConfirm,
    });
  });

  test('Cenário 1: pedido envia o email e mostra a confirmação', async () => {
    mockRequest.mockResolvedValueOnce({ detail: 'ok' });

    render(<ForgotPassword onBackToLogin={jest.fn()} />);

    fireEvent.change(screen.getByLabelText(/Email/i), {
      target: { value: 'maria@company.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Recover password$/i }));

    expect(await screen.findByText(/we sent a recovery link/i)).toBeInTheDocument();
    expect(mockRequest).toHaveBeenCalledWith('maria@company.com');
    // O reenvio fica bloqueado durante a contagem decrescente
    expect(screen.getByRole('button', { name: /Resend link in/i })).toBeDisabled();
  });

  test('Cenário 2: pedido mostra o erro devolvido pela API', async () => {
    mockRequest.mockRejectedValueOnce(new Error('Request was throttled.'));

    render(<ForgotPassword onBackToLogin={jest.fn()} />);

    fireEvent.change(screen.getByLabelText(/Email/i), {
      target: { value: 'maria@company.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Recover password$/i }));

    expect(await screen.findByText('Request was throttled.')).toBeInTheDocument();
  });

  test('Cenário 3: nova palavra-passe recusa confirmação diferente', () => {
    render(<ResetPassword uid="abc" token="tok" onDone={jest.fn()} />);

    fireEvent.change(screen.getByLabelText(/New password/i), {
      target: { value: 'NovaPassword123!' },
    });
    fireEvent.change(screen.getByLabelText(/Confirm password/i), {
      target: { value: 'OutraPassword123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save new password/i }));

    expect(screen.getByText('As palavras-passe não coincidem.')).toBeInTheDocument();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  test('Cenário 4: nova palavra-passe é guardada com uid e token', async () => {
    mockConfirm.mockResolvedValueOnce({ detail: 'ok' });

    render(<ResetPassword uid="abc" token="tok" onDone={jest.fn()} />);

    fireEvent.change(screen.getByLabelText(/New password/i), {
      target: { value: 'NovaPassword123!' },
    });
    fireEvent.change(screen.getByLabelText(/Confirm password/i), {
      target: { value: 'NovaPassword123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save new password/i }));

    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledWith('abc', 'tok', 'NovaPassword123!');
    });
    expect(await screen.findByText(/Password changed/i)).toBeInTheDocument();
  });
});