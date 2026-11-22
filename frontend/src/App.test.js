import { render, screen } from '@testing-library/react';
import App from './App';

test('renderiza o ecrã de login do Roadly quando não há sessão ativa', () => {
  render(<App />);
  expect(screen.getByRole('heading', { name: /Sign in/i })).toBeInTheDocument();
  expect(screen.getByText(/Roadly/i)).toBeInTheDocument();
});