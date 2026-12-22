import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { AuthProvider, useAuth } from './AuthContext';
import { setAuthToken } from '../services/api';

const USER = { id: 'shop1', shopName: 'Test Medical' };
const TOKEN = 'setu_auth_token';

function Probe() {
  const { user, loading, sessionNotice, logout } = useAuth();
  return (
    <div>
      <p data-testid="state">{loading ? 'loading' : user ? `in:${user.id}` : 'login page'}</p>
      <p data-testid="notice">{sessionNotice}</p>
      <button onClick={logout}>logout</button>
    </div>
  );
}

const answer = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });

async function openSite(fetchImpl) {
  global.fetch = jest.fn(fetchImpl);
  const view = render(<AuthProvider><Probe /></AuthProvider>);
  await waitFor(() => expect(screen.getByTestId('state').textContent).not.toBe('loading'));
  return view;
}
const state = () => screen.getByTestId('state').textContent;

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  localStorage.clear();
  setAuthToken(null);
  localStorage.setItem('pharmacy_auth_user', JSON.stringify(USER));
  localStorage.setItem(TOKEN, 'old-token');
});
afterEach(() => jest.restoreAllMocks());

test('renewed token from the server is saved and used', async () => {
  await openSite(answer(200, { user: USER, token: 'new-token' }));
  expect(state()).toBe('in:shop1');
  expect(localStorage.getItem(TOKEN)).toBe('new-token');
});

test('no renewal -> same token stays', async () => {
  await openSite(answer(200, { user: USER }));
  expect(localStorage.getItem(TOKEN)).toBe('old-token');
});

test('renewed token cannot be saved -> still logged in with the old one', async () => {
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
  await openSite(answer(200, { user: USER, token: 'new-token' }));
  expect(state()).toBe('in:shop1');
  expect(localStorage.getItem(TOKEN)).toBe('old-token');
});

test.each([
  ['no internet', async () => { throw new TypeError('Failed to fetch'); }],
  ['server error', answer(500, { error: 'Internal server error' })],
  ['server starting up (HTML page)', async () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError('<'); } })],
  ['route missing (404)', answer(404, { error: 'Route not found' })],
])('%s -> stays logged in', async (_name, impl) => {
  await openSite(impl);
  expect(state()).toBe('in:shop1');
  expect(localStorage.getItem(TOKEN)).toBe('old-token');
});

test('server rejects the token -> login page with the reason', async () => {
  await openSite(answer(401, { error: 'Session expired', code: 'AUTH_INVALID' }));
  expect(state()).toBe('login page');
  expect(screen.getByTestId('notice').textContent).toMatch(/Session expire/);
  expect(localStorage.getItem(TOKEN)).toBeNull();
});

test('logout removes the login; next visit shows the login page', async () => {
  const view = await openSite(answer(200, { user: USER }));
  act(() => screen.getByText('logout').click());
  expect(localStorage.getItem(TOKEN)).toBeNull();
  view.unmount();
  await openSite(answer(200, { user: USER }));
  expect(state()).toBe('login page');
});
