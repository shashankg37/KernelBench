import { downloadRun } from './run-export';

export default function RunExport({ run }) {
  return <div className="inline" role="group" aria-label="Export run evidence">
    <button type="button" disabled={!run?.events} onClick={() => downloadRun(run, 'json')}>Download JSON</button>
    <button type="button" disabled={!run?.events} onClick={() => downloadRun(run, 'md')}>Download report</button>
  </div>;
}
