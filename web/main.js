import './style.css';
import { createGlobe, SHOW_LAND_BY_DEFAULT } from './globe.js';
import { elapsedMonths, updateSnapshot, validateDays, validateSpeed } from './state.js';
import { loadRuntimeConfig, resolveWebSocketUrl } from './runtime-config.js';
import { scheduleReconnect } from './reconnect.js';

const byId = (id) => document.getElementById(id);
const cityDetails = byId('city-details');
const globe = createGlobe(byId('globe'), byId('tooltip'), (node) => {
  cityDetails.hidden = !node;
  byId('city-details-text').textContent = node
    ? `${node.label ?? node.id} · ${node.kind ?? ''} · Level: ${node.level ?? ''}`
    : '';
});
const showLand = byId('show-land');
showLand.checked = SHOW_LAND_BY_DEFAULT;
showLand.addEventListener('change', (event) => globe.setShowLand(event.target.checked));
byId('close-city-details').addEventListener('click', () => globe.clearSelection());
const connection = byId('connection');
const controls = byId('controls');
const error = byId('error');
let socket;
let snapshot = null;

function showError(message) {
  error.textContent = message;
  error.hidden = false;
}

function send(command) {
  if (!socket || socket.readyState !== WebSocket.OPEN || controls.disabled) {
    showError('Not connected to the simulation.');
    return;
  }
  error.hidden = true;
  socket.send(JSON.stringify(command));
}

function connect(webSocketUrl) {
  connection.textContent = 'Connecting…';
  controls.disabled = true;
  socket = new WebSocket(webSocketUrl);
  socket.onmessage = ({ data }) => {
    let event;
    try {
      event = JSON.parse(data);
    } catch {
      showError('Received an invalid message from the server.');
      return;
    }
    if (event.type === 'error') {
      showError(`Server: ${event.message}`);
      return;
    }
    if (event.type === 'snapshot') {
      globe.clearFlights();
      byId('speed').value = event.snapshot.days_per_sec;
      controls.disabled = false;
      connection.textContent = 'Connected';
    }
    snapshot = updateSnapshot(snapshot, event);
    if (!snapshot) return;
    if (event.type === 'snapshot') {
      globe.setGraph(snapshot.nodes, snapshot.links);
    }
    if (event.type === 'flow_event') {
      globe.updateLevels(event);
      globe.addFlight(event);
    }
    const months = elapsedMonths(snapshot);
    byId('day').textContent = `Day ${snapshot.sim_day} / ${snapshot.cycle_days}`;
    byId('months').textContent = `${months} ${months === 1 ? 'month' : 'months'} elapsed`;
  };
  socket.onclose = () => {
    controls.disabled = true;
    snapshot = null;
    globe.clearFlights();
    connection.textContent = 'Disconnected · reconnecting…';
    scheduleReconnect(connect, webSocketUrl);
  };
}

byId('resume').addEventListener('click', () => send({ type: 'resume' }));
byId('pause').addEventListener('click', () => send({ type: 'pause' }));
byId('reset').addEventListener('click', () => send({ type: 'reset' }));
byId('step-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const days = validateDays(byId('days').value);
  if (days === null) return showError('Step days must be an integer between 1 and 10000.');
  send({ type: 'step', days });
});
byId('speed-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const speed = validateSpeed(byId('speed').value);
  if (speed === null) return showError('Speed must be between 0.001 and 1000 days per second.');
  send({ type: 'set_speed', days_per_sec: speed });
});

loadRuntimeConfig()
  .then(({ websocketUrl }) => connect(resolveWebSocketUrl(websocketUrl, location)))
  .catch((cause) => {
    connection.textContent = 'Configuration error';
    showError(`Unable to load runtime configuration: ${cause.message}`);
  });
