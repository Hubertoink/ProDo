// Test-only service for an isolated Docker network. No production endpoint overrides.
const http = require('node:http');
let version = 1234;
http
  .createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    const path = new URL(req.url, 'http://mock');
    res.setHeader('content-type', 'application/json');
    const ok = (value) => res.end(JSON.stringify(value));
    const fail = () => {
      res.statusCode = 400;
      ok({ error: 'Bad request' });
    };
    const item = {
      id: 'DAmock',
      title: 'Plakat aus Ordner',
      updated_at: version,
      thumbnail: { url: 'https://document-export.canva.com/mock.png' },
      urls: {
        edit_url: 'https://www.canva.com/api/design/private/edit',
        view_url: 'https://www.canva.com/api/design/private/view',
      },
    };
    const auth = req.headers.authorization;
    if (path.pathname === '/short/abc123xyz98765' && !path.search && !auth) {
      res.writeHead(302, { location: 'https://www.canva.com/design/DAshort/key/edit?track=1' });
      return res.end();
    }
    if (
      path.pathname === '/oembed' &&
      !auth &&
      path.searchParams.get('url') === 'https://www.canva.com/design/DAshort/key/view'
    ) {
      return ok({ thumbnail_url: 'https://www.canva.com/design/DAshort/screen?type=thumbnail' });
    }
    if (path.pathname.startsWith('/rest/v1/oauth/')) {
      const form = new URLSearchParams(data);
      if (auth !== 'Basic ' + Buffer.from('client:secret').toString('base64')) return fail();
      if (path.pathname.endsWith('/revoke')) return form.get('token') === 'mock-refresh2' ? ok({}) : fail();
      if (
        form.get('grant_type') === 'authorization_code' &&
        form.get('code') === 'mock' &&
        form.get('code_verifier')?.length === 64
      )
        return ok({ access_token: 'mock-access', refresh_token: 'mock-refresh1', expires_in: 30 });
      if (form.get('grant_type') === 'refresh_token' && form.get('refresh_token') === 'mock-refresh1')
        return ok({ access_token: 'mock-access2', refresh_token: 'mock-refresh2', expires_in: 3600 });
      return fail();
    }
    if (auth === 'Bearer mock-access' && path.pathname === '/rest/v1/users/me')
      return ok({ team_user: { user_id: 'U1', team_id: 'T1' } });
    if (auth !== 'Bearer mock-access2') return fail();
    switch (path.pathname) {
      case '/rest/v1/designs':
        return ok({ items: [{ ...item, id: 'DA2', title: 'Weitere Designs' }] });
      case '/rest/v1/folders/Folder1/items':
        return ok({ items: [{ type: 'design', design: item }] });
      case '/rest/v1/designs/DAmock':
        version++;
        return ok({ design: item });
      default:
        return fail();
    }
  })
  .listen(8090);
