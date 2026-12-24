import { createBrowserRouter } from '@lithent/router';
import { sendJson } from '@/data/api';

export { createBrowserRouter as createRecordedRouter };

export const sendReport = () =>
  sendJson<{ name: string }>('POST', '/api/reports', {
    createdAt: new Date().toISOString(),
    url: location.href,
  });
