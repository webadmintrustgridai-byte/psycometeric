import { createCentralAuth } from './_central/core.js';
import { createWorkspaces } from './_workspaces/server.js';

/** The same sign-in cookies as /api/central, which also creates and ends the session. */
const auth = createCentralAuth({
  applicationId: 'online_testing',
  cookiePrefix: 'tgtest',
  requireAdminMfa: false,
  allowReviewers: true
});

export const POST = createWorkspaces({ auth, applicationId: 'online_testing' });
