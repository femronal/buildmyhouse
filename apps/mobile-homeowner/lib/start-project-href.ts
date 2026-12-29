export const START_PROJECT_PATH = '/start';

/** Old start-project routes used the location picker. Send those readers to /start. */
export function resolveStartProjectHref(href: string) {
  const value = String(href || '').trim();
  if (
    value.startsWith('/projects/new') ||
    value === '/location' ||
    value.startsWith('/location?')
  ) {
    return START_PROJECT_PATH;
  }
  return value;
}
