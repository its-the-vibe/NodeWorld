export function updateSnapshot(snapshot, event) {
  if (event.type === 'snapshot') return event.snapshot;
  if (!snapshot) return snapshot;
  if (event.type === 'day_tick') {
    return { ...snapshot, sim_day: event.sim_day, elapsed_days: snapshot.elapsed_days + 1 };
  }
  if (event.type !== 'flow_event') return snapshot;

  return {
    ...snapshot,
    nodes: snapshot.nodes.map((node) => {
      let level = node.level;
      if (node.id === event.from) level = event.source_level;
      if (node.id === event.to) level = event.target_level;
      return level === node.level ? node : { ...node, level };
    }),
  };
}

export function elapsedMonths(snapshot) {
  return Math.floor(snapshot.elapsed_days / snapshot.cycle_days);
}

export function validateDays(value) {
  const days = Number(value);
  return value.trim() !== '' && Number.isInteger(days) && days >= 1 && days <= 10000
    ? days : null;
}

export function validateSpeed(value) {
  const speed = Number(value);
  return value.trim() !== '' && Number.isFinite(speed) && speed >= 0.001 && speed <= 1000
    ? speed : null;
}
