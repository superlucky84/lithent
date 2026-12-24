export const getJson = async <T>(path: string): Promise<T> => {
  const response = await fetch(path);
  if (!response.ok) throw response;
  return response.json();
};

export const sendJson = async <T>(
  method: 'POST' | 'PUT',
  path: string,
  body: unknown
): Promise<T> => {
  const response = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw response;
  return response.json();
};
