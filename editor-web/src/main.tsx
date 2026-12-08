import { createRoot } from 'react-dom/client';
import { boot } from '@tentap/web/runtime';

import './fonts.css';
import './styles.css';
import { Page } from './Page';

/** The app writes the boot config into the page before this runs; the runtime waits for a late one. */
const runtime = boot();
runtime.whenConfigured(() => {
  try {
    createRoot(document.getElementById('root')!).render(<Page />);
  } catch (error) {
    runtime.reportBootError(error);
    throw error;
  }
});
