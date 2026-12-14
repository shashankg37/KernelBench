import { useEffect, useRef, useState } from 'react';
import OptimizationAnimation from '../OptimizationAnimation';

const preview = '';
const providers = ['Email', 'GitHub', 'Google'];
const mark = '/sign-in/mark.svg?v=transparent-mark';

export default function SignIn() {
  const [showEmail, setShowEmail] = useState(false);
  const [status, setStatus] = useState(preview);
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const email = useRef(null);
  const emailButton = useRef(null);
  const restoreFocus = useRef(false);

  useEffect(() => {
    if (showEmail) email.current.focus();
    else if (restoreFocus.current) emailButton.current.focus();
  }, [showEmail]);

  function choose(method) {
    if (method === 'Email') {
      setStatus(preview);
      setShowEmail(true);
    } else {
      setStatus(method + ' sign-in is coming soon. Please continue with email.');
    }
  }

  return <>
    <header>
      <a aria-label="KernelBench home" className="brand" href="/">
        <span><img alt="" src={mark} />KernelBench</span>
        <small>Kernel optimization workbench</small>
      </a>
    </header>
    <main>
      <div className="panel">
        <aside aria-labelledby="intro-title" className="intro">
          <h2 id="intro-title">Optimize PyTorch operators<br />with verified GPU kernels.</h2>
          <p>Generate Triton candidates, verify their outputs, and benchmark passing kernels on real GPUs.</p>
          <OptimizationAnimation />
        </aside>
        <section aria-labelledby={showEmail ? 'email-title' : 'title'} className="auth">
          <div className="view">
            <img alt="" className="mark" height="40" src={mark} width="40" />
            {showEmail ? (
              <form aria-describedby="auth-status" aria-labelledby="email-title" id="email-form" onSubmit={async event => {
                event.preventDefault();
                if (busy) return;
                const form = new FormData(event.currentTarget);
                setBusy(true);
                setStatus('');
                try {
                  const response = await fetch('/api/auth/' + (register ? 'register' : 'login'), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(Object.fromEntries(form)),
                  });
                  const result = await response.json();
                  if (!response.ok) throw new Error(typeof result.detail === 'string' ? result.detail : 'Check your email and password.');
                  location.assign('/workbench/');
                } catch (error) {
                  setStatus(error.message);
                } finally {
                  setBusy(false);
                }
              }}>
                <button className="back" type="button" onClick={() => {
                  restoreFocus.current = true;
                  setStatus(preview);
                  setShowEmail(false);
                }}><img alt="" src="/sign-in/back.svg" />Back</button>
                <h2 id="email-title">{register ? 'Create your account' : 'Sign in with email'}</h2>
                <label htmlFor="email">Email address</label>
                <input ref={email} id="email" name="email" autoComplete="email" maxLength={254} placeholder="you@example.com" required type="email" />
                <label htmlFor="password">Password</label>
                <input id="password" name="password" type="password" required minLength={12} maxLength={128}
                  autoComplete={register ? 'new-password' : 'current-password'} placeholder="At least 12 characters" />
                <button className="primary" type="submit" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}</button>
                <button type="button" disabled={busy} onClick={() => { setRegister(!register); setStatus(''); }}>
                  {register ? 'Already have an account? Sign in' : 'Create an account'}
                </button>
              </form>
            ) : (
              <div id="methods">
                <h1 id="title">Sign in to KernelBench</h1>
                <div className="providers">
                  {providers.map(method => (
                    <button key={method} ref={method === 'Email' ? emailButton : null}
                      className={method === 'Email' ? 'primary' : 'provider-mock'}
                      aria-describedby={method === 'Email' ? undefined : 'auth-status'}
                      type="button" onClick={() => choose(method)}>
                      <img alt="" src={`/sign-in/${method.toLowerCase()}.svg`} />{method === 'Email' ? 'Email' : `Continue with ${method}`}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <p className="status" id="auth-status" role="status">{status}</p>
            <p className="home"><a href="/workbench/">Open the local dashboard</a></p>
            <p className="home">Return to the <a href="/">KernelBench homepage</a></p>
          </div>
        </section>
      </div>
    </main>
  </>;
}
