import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import App from './App';

test('renderiza o ecrã de login do Roadly quando não há sessão ativa', async () => {
  render(<App />);
  expect(await screen.findByRole('heading', { name: /Sign in/i })).toBeInTheDocument();
  expect(screen.getByText(/Roadly/i)).toBeInTheDocument();
});