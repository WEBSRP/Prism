const loaders = {
  music: () => import('../widgets/music.js'),
  clipboard: () => import('../widgets/clipboard.js'),
  clock: () => import('../widgets/clock.js'),
  calendar: () => import('../widgets/calendar.js'),
  reminders: () => import('../widgets/reminders.js'),
  notes: () => import('../widgets/notes.js'),
  quotes: () => import('../widgets/quotes.js'),
  agents: () => import('../widgets/agents.js'),
  sports: () => import('../widgets/sports.js'),
  infrastructure: () => import('../widgets/infrastructure.js')
};
export function load(kind) {
  return loaders[kind]();
}
