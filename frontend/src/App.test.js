import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import App from './App';

test('renderiza o ecrã de login do Roadly quando não há sessão ativa', async () => {
  // Sem sessão: o refresh do AuthContext falha e a app mostra o login
  global.fetch = jest.fn(() => Promise.resolve({ ok: false, status: 401, json: async () => ({}) }));
  render(<App />);
  expect(await screen.findByRole('heading', { name: /Sign in/i })).toBeInTheDocument();
  expect(screen.getAllByText(/Roadly/i).length).toBeGreaterThan(0);
});