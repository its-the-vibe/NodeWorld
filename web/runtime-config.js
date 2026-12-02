export async function loadRuntimeConfig(fetchConfig = fetch) {
  const response = await fetchConfig('/config.json', { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}.`);
  }

  let config;
  try {
    config = await response.json();
  } catch {
    throw new Error('Response is not valid JSON.');
  }
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('Configuration must be a JSON object.');
  }

  const { websocketUrl } = config;
  if (websocketUrl === undefined || (typeof websocketUrl === 'string' && !websocketUrl.trim())) {
    return { websocketUrl: null };
  }
  if (typeof websocketUrl !== 'string') {
    throw new Error('websocketUrl must be a WebSocket URL string.');
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(websocketUrl.trim());
  } catch {
    throw new Error('websocketUrl must be an absolute ws:// or wss:// URL.');
  }
  if (!['ws:', 'wss:'].includes(parsedUrl.protocol) ||
      !parsedUrl.hostname ||
      parsedUrl.username ||
      parsedUrl.password ||
      parsedUrl.hash) {
    throw new Error('websocketUrl must be an absolute ws:// or wss:// URL without credentials or a fragment.');
  }

  return { websocketUrl: parsedUrl.href };
}

export function resolveWebSocketUrl(websocketUrl, pageLocation) {
  return websocketUrl ??
    `${pageLocation.protocol === 'https:' ? 'wss:' : 'ws:'}//${pageLocation.host}/ws`;
}
