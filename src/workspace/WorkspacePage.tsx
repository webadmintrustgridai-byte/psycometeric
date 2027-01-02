import { Workspace } from './workspace';
import { ApiService } from '../services/apiService';
import { centralAuth } from '../services/central-client';

const toSignIn = () => window.location.assign('/admin');

/** Who may see what is decided by the server for every request, not by this page. */
export const WorkspacePage = () => (
  <Workspace
    product="DeepVector"
    home={{ to: '/admin', label: '← DeepVector administration' }}
    onSignIn={toSignIn}
    onSignOut={() => {
      ApiService.logout();
      void centralAuth.logout().finally(toSignIn);
    }}
  />
);
