import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App';
import { ApiError } from './services/api';
import { seedFromSnapshot } from './services/snapshot';
import './styles/tokens.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2,
      refetchOnWindowFocus: false,
    },
  },
});

// Show the menu, hours and page text baked in at build time straight away; live data follows.
seedFromSnapshot(queryClient);

// On the static host the API lives on Render, which sleeps when idle. Nudge it awake as soon as
// someone opens the site, so it is ready by the time they order or book a table.
const apiOrigin = import.meta.env.VITE_API_ORIGIN;
if (apiOrigin) fetch(`${apiOrigin}/api/health`, { mode: 'no-cors', cache: 'no-store' }).catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
