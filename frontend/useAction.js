import { useRef, useState } from 'react';

export default function useAction() {
  const pending = useRef(false);
  const [state, setState] = useState({ busy: false, message: '', error: false });
  async function perform(message, work) {
    if (pending.current) return;
    pending.current = true;
    setState({ busy: true, message, error: false });
    try {
      setState({ busy: false, message: await work() || '', error: false });
    } catch (error) {
      setState({ busy: false, message: error.message, error: true });
    } finally {
      pending.current = false;
    }
  }
  return { ...state, perform, progress: message => setState({ busy: true, message, error: false }) };
}
