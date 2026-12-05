import './polyfills';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

// Dynamic import ensures globalThis.Buffer polyfill initializes before @solana/web3.js loads.
import('./App').then(({ default: App }) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
});

