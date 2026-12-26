import React from "react";

export function DataState({ status, children, onRetry }) {
  if (status === "loading")
    return (
      <section className="panel data-state" role="status" aria-live="polite">
        <span className="loading-dot" />
        Loading demonstration snapshot…
      </section>
    );
  if (status === "error")
    return (
      <section className="panel data-state" role="alert">
        <h2>Snapshot could not be loaded</h2>
        <p>
          This is a simulated connection error. Your saved drafts and versions
          are unchanged.
        </p>
        <button onClick={onRetry}>Retry</button>
      </section>
    );
  if (status === "empty")
    return (
      <section className="panel data-state">
        <h2>No data in this view</h2>
        <p>
          There are no executions or optimizations to display in this
          empty-state preview.
        </p>
        <button onClick={onRetry}>Restore demonstration data</button>
      </section>
    );
  return (
    <>
      {status === "partial" && (
        <div className="notice" role="status">
          Partial snapshot preview , some trace records may be missing.
          Evaluation evidence must be complete before review.
        </div>
      )}
      {children}
    </>
  );
}
export class WorkspaceBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main className="recovery">
        <h1>AGNES needs to reload this view</h1>
        <p>
          The workspace encountered an unexpected display error. Saved browser
          data has not been reset.
        </p>
        <button
          onClick={() => {
            location.hash = "Overview";
            location.reload();
          }}
        >
          Reload overview
        </button>
      </main>
    ) : (
      this.props.children
    );
  }
}
