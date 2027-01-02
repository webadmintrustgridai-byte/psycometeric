import React, { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// Students never load the code of the staff workspace.
const WorkspacePage = lazy(() =>
  import('./workspace/WorkspacePage').then(module => ({ default: module.WorkspacePage }))
);
const isWorkspace = /^\/workspace\/?$/i.test(window.location.pathname);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isWorkspace ? (
      <Suspense fallback={null}>
        <WorkspacePage />
      </Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>
);
