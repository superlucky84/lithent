import { createFlightRecorder } from '@axtape/core/recorder';
import { createBrowserRouter } from '@lithent/router';
import type { RouteObject } from '@lithent/router';
import { createLithentRecorder } from '@lithent/router/recorder';
import { sendJson } from '@/data/api';

const lithent = createLithentRecorder();
const recorder = createFlightRecorder({ adapters: [lithent] });
recorder.start();

/** The recorder sees the first page load too, so it makes the router. */
export const createRecordedRouter = (routes: RouteObject[]) =>
  lithent.connect(createBrowserRouter, routes);

export const sendReport = () =>
  sendJson<{ name: string }>(
    'POST',
    '/api/reports',
    recorder.exportTape('Report a problem')
  );
