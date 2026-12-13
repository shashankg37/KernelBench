import { hydrateRoot } from 'react-dom/client';
import App from './App';

const root = document.getElementById('kernelbench-app');
hydrateRoot(root, <App page={root.dataset.reactPage} />);
