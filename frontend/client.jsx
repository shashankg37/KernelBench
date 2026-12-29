import { hydrateRoot } from 'react-dom/client';
import App from './App';

const root = document.getElementById('kernelbench-app');
const currentRun = new URLSearchParams(location.search).get('run');
if (currentRun && ['candidates', 'evaluation'].includes(root.dataset.reactPage)) {
  for (const link of root.querySelectorAll('.run-view-tabs a')) {
    const url = new URL(link.href, location.href);
    url.searchParams.set('run', currentRun);
    link.href = url.pathname + url.search;
  }
}
const originalFetch = window.fetch.bind(window);
window.fetch = async (...args) => {
  const response = await originalFetch(...args);
  const target = new URL(typeof args[0] === 'string' ? args[0] : args[0].url, location.href);
  if (response.status === 401 && target.origin === location.origin &&
      target.pathname.startsWith('/api/') && location.pathname.startsWith('/workbench/')) {
    location.replace('/sign-in/');
  }
  return response;
};
hydrateRoot(root, <App page={root.dataset.reactPage} />);
