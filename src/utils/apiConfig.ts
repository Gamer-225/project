export function resolveApiBaseUrl(): string {
  const apiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
  if (apiUrl) {
    return apiUrl.replace(/\/$/, '');
  }

  const wsUrl = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
  if (wsUrl) {
    return wsUrl
      .replace(/\/ws\/?$/, '')
      .replace(/\/$/, '')
      .replace(/^wss:/i, 'https:')
      .replace(/^ws:/i, 'http:');
  }

  return '';
}

export function resolveApiUrl(path: string): string {
  const base = resolveApiBaseUrl();
  return `${base}${path}`;
}

export function resolveWebSocketUrl(): string {
  const configured = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
  if (configured) {
    const clean = configured.replace(/\/$/, '');
    return clean.endsWith('/ws') ? clean : `${clean}/ws`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
