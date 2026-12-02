import { buildCopilot, LAUNCHER_PATH } from './hoard-commons/copilot.js';

const SETTINGS_PATH = '/api/copilot/settings';

export function installCookCopilot(app, identityDir) {
  if (process.env.HOARD_COPILOT?.trim() === '0') return;
  let copilot;
  const current = () => (copilot ??= buildCopilot({ appId: 'cookhoard', appName: 'CookHoard', dataDir: identityDir }));
  app.locals.hoardCopilotReady = async () => current().info;

  app.get('/api/copilot/info', (req, res) => {
    const { app_id: appId, data_space_id: space } = current().info;
    res.json({ app_id: appId, app_name: 'CookHoard', data_space_id: space, panel_url: '/api/copilot/panel.js',
      server: '/', tool_server_id: appId, settings_url: SETTINGS_PATH });
  });
  app.get('/api/copilot/panel.js', (req, res) => current().handlers.panel(req, res));
  app.get(LAUNCHER_PATH, (req, res) => current().handlers.launcher(req, res));
  app.post('/api/copilot/proxy', (req, res) => current().handlers.proxy(req, res));
  app.get(SETTINGS_PATH, (req, res) => {
    // When settings are opened, let the shared relay resolve the active Faustus address.
    const sendJson = res.json.bind(res);
    res.json = (info) => info.settings_url ? res.redirect(info.settings_url) : sendJson(info);
    return current().handlers.info(req, res);
  });
}
