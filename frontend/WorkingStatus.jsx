export default function WorkingStatus({ message }) {
  return <div className="working-status" role="status" aria-live="polite">
    <details open><summary><span className="working-orb" aria-hidden="true"/><span className="working-label">Working</span></summary>
      <p>{message}</p>
    </details>
  </div>;
}
