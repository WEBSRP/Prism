export const defaultInterval = 600;

export const services = {
  cricket: ['Cricbuzz', 'CricketData'],
  football: ['ESPN', 'API-Football']
};

export function selection(data) {
  const {sport, match} = data ?? {};
  const playback = data?.paused === true ? {paused: true} : {};
  if (!Object.hasOwn(services, sport) || typeof match !== 'string') return playback;
  const apiCricket = sport === 'cricket' && /^api:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(match);
  if (!apiCricket && !/^[1-9]\d{0,11}$/.test(match) &&
      !(sport === 'football' && /^api:[1-9]\d{0,11}$/.test(match))) return playback;
  const {start, names} = data.identity ?? {};
  if (Number.isSafeInteger(start) && start > 0 && start < 1e11 && Array.isArray(names) &&
      names.length === 2 && names.every(n => typeof n === 'string' && n.length <= 90 && !n.includes('\0')))
    return {...playback, sport, match, identity: {start, names}};
  return {...playback, sport, match};
}

export function picked(sport, match, row, paused) {
  const identity = row && {start: row.start, names: row.teams.map(t => t.name)};
  return selection({sport, match, identity, paused});
}

export function options(settings, sport) {
  return {
    mode: settings.get_string(sport + '-source'),
    limit: settings.get_int(sport + '-limit'),
    revision: settings.get_int(sport + '-revision')
  };
}
