export function scheduleReconnect(connect, webSocketUrl, schedule = setTimeout) {
  schedule(() => connect(webSocketUrl), 2000);
}
