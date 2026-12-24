import { createFlightRecorder } from '@axtape/core/recorder';
import { createBrowserRouter } from '@lithent/router';
import { sendJson } from '@/data/api';

const recorder = createFlightRecorder();
recorder.start();

export { createBrowserRouter as createRecordedRouter };

export const sendReport = () =>
  sendJson<{ name: string }>(
    'POST',
    '/api/reports',
    recorder.exportTape('Report a problem')
  );
