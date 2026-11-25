import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoginPage } from './auth-pages';

function setup(fetchImpl: typeof fetch) {
  vi.stubGlobal('fetch', vi.fn(fetchImpl));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('LoginPage', () => {
  it('validates before calling the API', async () => {
    const calls: string[] = [];
    setup(async (u) => {
      calls.push(String(u));
      return json(401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
    });
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
    expect(calls.some((c) => c.includes('/login'))).toBe(false);
  });

  it('shows the server error and sends the CSRF header', async () => {
    let loginHeaders: Headers | undefined;
    setup(async (u, init) => {
      const url = String(u);
      if (url.endsWith('/csrf')) return json(200, { csrfToken: 'tok' });
      if (url.endsWith('/login')) {
        loginHeaders = new Headers(init?.headers);
        return json(401, { error: { code: 'UNAUTHORIZED', message: 'Email or password is incorrect.' } });
      }
      return json(401, { error: { code: 'UNAUTHORIZED', message: 'Please sign in.' } });
    });
    await userEvent.type(screen.getByLabelText('Email'), 'owner@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
    await waitFor(() => expect(loginHeaders?.get('X-CSRF-Token')).toBe('tok'));
  });
});
