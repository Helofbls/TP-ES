import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import FeatureRequestDetail from './FeatureRequestDetail';

const AUTH = { token: 'abc', user: { role: 'product_owner' } };
jest.mock('../context/AuthContext', () => ({ useAuth: () => AUTH }));

const json = (data) => Promise.resolve({ ok: true, json: async () => data });

beforeEach(() => {
  global.fetch = jest.fn((url) => {
    if (url.endsWith('/requests/7/'))
      return json({ id: 7, title: 'Export', description: 'PDF', status: 'approved' });
    if (url.includes('/versions/'))
      return json([{ number: 1, summary: 'Submitted', saved_at: '2026-12-01T10:00:00Z', title: 'Export' }]);
    if (url.includes('/user-stories/?request=7'))
      return json([{ id: 12, code: 'US-12', goal: 'export a report', status_label: 'To do' }]);
    return json([]);
  });
});

test('mostra as user stories ligadas, abre a story e lista as versões', async () => {
  const onOpenStory = jest.fn();
  render(<FeatureRequestDetail requestId={7} onOpenStory={onOpenStory} />);

  fireEvent.click(await screen.findByRole('button', { name: /US-12/ }));
  expect(onOpenStory).toHaveBeenCalledWith(7, 12);

  fireEvent.click(screen.getByRole('button', { name: 'Versions (1)' }));
  expect(screen.getByText('Submitted')).toBeInTheDocument();
});
