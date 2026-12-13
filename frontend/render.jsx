import { renderToString } from 'react-dom/server';
import App, { pages } from './App';

export const renderedPages = Object.entries(pages).map(([page, entry]) => ({
  page,
  path: entry.url,
  html: renderToString(<App page={page} />),
}));
