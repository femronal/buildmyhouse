import { adminInviteAcceptUrl, PROD_ADMIN_APP_URL, resolveAdminAppBaseUrl } from './admin-app-url';

function reader(values: Record<string, unknown>) {
  return { get: (key: string) => values[key] };
}

describe('resolveAdminAppBaseUrl', () => {
  it('uses ADMIN_DASHBOARD_URL and strips trailing slashes', () => {
    const warn = jest.fn();
    expect(
      resolveAdminAppBaseUrl(
        reader({ ADMIN_DASHBOARD_URL: 'https://admin.example.test///' }),
        { env: 'production', warn },
      ),
    ).toBe('https://admin.example.test');
    expect(warn).not.toHaveBeenCalled();
  });

  it('uses ADMIN_APP_URL when ADMIN_DASHBOARD_URL is missing', () => {
    const warn = jest.fn();
    expect(
      resolveAdminAppBaseUrl(reader({ ADMIN_APP_URL: 'https://admin.example.test/' }), {
        env: 'development',
        warn,
      }),
    ).toBe('https://admin.example.test');
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(['', 'null', 'NULL', 'undefined', 'Undefined', ' none ', undefined, null])(
    'ignores %p and uses the next valid admin URL',
    (bad) => {
      const warn = jest.fn();
      expect(
        resolveAdminAppBaseUrl(
          reader({
            ADMIN_DASHBOARD_URL: bad,
            ADMIN_APP_URL: 'https://fallback.example.test',
          }),
          { env: 'test', warn },
        ),
      ).toBe('https://fallback.example.test');
      expect(warn).not.toHaveBeenCalled();
    },
  );

  it('falls back to the production admin app when the env is missing', () => {
    const warn = jest.fn();
    const url = resolveAdminAppBaseUrl(reader({}), { env: 'production', warn });
    expect(url).toBe(PROD_ADMIN_APP_URL);
    expect(url).not.toContain('localhost');
    expect(url).not.toContain('127.0.0.1');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/missing or invalid/i);
    expect(String(warn.mock.calls[0][0])).toContain(PROD_ADMIN_APP_URL);
  });

  it('ignores a localhost admin URL in production', () => {
    const warn = jest.fn();
    const url = resolveAdminAppBaseUrl(
      reader({ ADMIN_DASHBOARD_URL: 'http://localhost:3001' }),
      { env: 'production', warn },
    );
    expect(url).toBe('https://admin.buildmyhouse.app');
    expect(url).not.toContain('localhost');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/missing or invalid/i);
    expect(String(warn.mock.calls[0][0])).toContain('https://admin.buildmyhouse.app');
  });

  it('ignores a loopback IP admin URL in production', () => {
    const warn = jest.fn();
    expect(
      resolveAdminAppBaseUrl(reader({ ADMIN_DASHBOARD_URL: 'http://127.0.0.1:3001/' }), {
        env: 'production',
        warn,
      }),
    ).toBe(PROD_ADMIN_APP_URL);
    expect(warn).toHaveBeenCalled();
  });

  it('falls back to localhost in development when the env is missing', () => {
    const warn = jest.fn();
    expect(resolveAdminAppBaseUrl(reader({}), { env: 'development', warn })).toBe(
      'http://localhost:3001',
    );
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/missing or invalid/i);
    expect(String(warn.mock.calls[0][0])).toContain('http://localhost:3001');
  });

  it('builds the accept-invite link on the production admin app when env is unset', () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousDashboard = process.env.ADMIN_DASHBOARD_URL;
    const previousApp = process.env.ADMIN_APP_URL;
    delete process.env.ADMIN_DASHBOARD_URL;
    delete process.env.ADMIN_APP_URL;
    process.env.NODE_ENV = 'production';
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      expect(adminInviteAcceptUrl('abc123')).toBe(
        'https://admin.buildmyhouse.app/accept-invite?token=abc123',
      );
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
      if (previousDashboard === undefined) delete process.env.ADMIN_DASHBOARD_URL;
      else process.env.ADMIN_DASHBOARD_URL = previousDashboard;
      if (previousApp === undefined) delete process.env.ADMIN_APP_URL;
      else process.env.ADMIN_APP_URL = previousApp;
    }
  });
});
