import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../context/AuthContext';
import { isDemoModeEnabled } from '../lib/demoMode';
import { resolveWebSocketUrl } from '../lib/realtime/RealtimeClient';

function renderAt(path: string) {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  );
}

/** Simulates a `vite build` bundle as served from Vercel (import.meta.env.DEV is false there). */
function asProductionBuild(enableDemo?: 'true') {
  vi.stubEnv('DEV', false);
  vi.stubEnv('PROD', true);
  vi.stubEnv('VITE_ENABLE_DEMO_MODE', enableDemo ?? '');
}

describe('Production build: demo / preview mode is gated off', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps demo mode on for dev and tests, off for production, and on again only by opt-in', () => {
    expect(isDemoModeEnabled()).toBe(true);
    asProductionBuild();
    expect(isDemoModeEnabled()).toBe(false);
    asProductionBuild('true');
    expect(isDemoModeEnabled()).toBe(true);
  });

  it('starts signed out and sends a protected hub route to the sign-in page', () => {
    asProductionBuild();
    renderAt('/ct-hub');

    expect(screen.getByRole('button', { name: /Sign In to KUETcord/i })).toBeInTheDocument();
    // No sample CR is signed in and no fixture CT data is rendered.
    expect(screen.queryByText(/Karim Rahman/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Interactive Preview/i)).not.toBeInTheDocument();
  });

  it('hides the one-click preview role buttons on the sign-in page', () => {
    asProductionBuild();
    renderAt('/auth');

    expect(screen.queryByText(/Try any role/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Admin$/ })).not.toBeInTheDocument();
  });

  it('redirects the admin console and chat to sign-in when nobody is signed in', () => {
    asProductionBuild();
    const { unmount } = renderAt('/admin');
    expect(screen.getByRole('button', { name: /Sign In to KUETcord/i })).toBeInTheDocument();
    unmount();

    renderAt('/chat');
    expect(screen.getByRole('button', { name: /Sign In to KUETcord/i })).toBeInTheDocument();
  });

  it('still offers the preview switcher when a preview deployment opts in', () => {
    asProductionBuild('true');
    renderAt('/auth');

    expect(screen.getByText(/Try any role/i)).toBeInTheDocument();
  });
});

describe('resolveWebSocketUrl', () => {
  const vercel = { protocol: 'https:', host: 'kuetcord.vercel.app' };

  it('uses VITE_WS_URL exactly as given', () => {
    expect(resolveWebSocketUrl({ VITE_WS_URL: 'wss://api.example/ws/websocket' }, vercel)).toBe(
      'wss://api.example/ws/websocket',
    );
  });

  it('appends the SockJS raw-transport suffix to VITE_WS_BASE_URL', () => {
    expect(resolveWebSocketUrl({ VITE_WS_BASE_URL: 'wss://kuetcord-backend.onrender.com/ws' }, vercel)).toBe(
      'wss://kuetcord-backend.onrender.com/ws/websocket',
    );
    expect(resolveWebSocketUrl({ VITE_WS_BASE_URL: 'wss://kuetcord-backend.onrender.com/ws/' }, vercel)).toBe(
      'wss://kuetcord-backend.onrender.com/ws/websocket',
    );
    expect(
      resolveWebSocketUrl({ VITE_WS_BASE_URL: 'wss://kuetcord-backend.onrender.com/ws/websocket' }, vercel),
    ).toBe('wss://kuetcord-backend.onrender.com/ws/websocket');
  });

  it('derives the socket from an absolute API base so a split deployment needs only one variable', () => {
    expect(
      resolveWebSocketUrl({ VITE_API_BASE_URL: 'https://kuetcord-backend.onrender.com/api/v1' }, vercel),
    ).toBe('wss://kuetcord-backend.onrender.com/ws/websocket');
    expect(resolveWebSocketUrl({ VITE_API_BASE_URL: 'http://localhost:8080/api/v1' }, vercel)).toBe(
      'ws://localhost:8080/ws/websocket',
    );
  });

  it('falls back to the page origin for local dev behind the Vite proxy', () => {
    expect(resolveWebSocketUrl({ VITE_API_BASE_URL: '/api/v1' }, { protocol: 'http:', host: 'localhost:5173' })).toBe(
      'ws://localhost:5173/ws/websocket',
    );
  });
});
