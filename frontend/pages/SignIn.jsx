import NavButton from '../NavButton';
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
  const [googleReady, setGoogleReady] = useState(false);
  const email = useRef(null);
  const emailButton = useRef(null);
  const restoreFocus = useRef(false);
  const googleButton = useRef(null);

  useEffect(() => {
    let cancelled = false;
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = async () => {
      try {
        const response = await fetch('/api/auth/google/config');
        if (!response.ok) throw new Error('Google sign-in is unavailable.');
        const config = await response.json();
        if (cancelled || !config.client_id) return;
        window.google.accounts.id.initialize({
          client_id: config.client_id, nonce: config.nonce,
          callback: async ({ credential }) => {
            setStatus('Signing in…');
            try {
              const result = await fetch('/api/auth/google', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ credential }),
              });
              const data = await result.json();
              if (!result.ok) throw new Error(data.detail || 'Google sign-in failed.');
              location.assign('/workbench/');
            } catch (error) { setStatus(error.message); }
          },
        });
        if (googleButton.current) window.google.accounts.id.renderButton(googleButton.current,
          { theme: 'outline', size: 'large', text: 'continue_with', width: 320 });
        setGoogleReady(true);
      } catch (error) { if (!cancelled) setStatus(error.message); }
    };
    document.head.appendChild(script);
    return () => { cancelled = true; script.remove(); };
  }, []);

  useEffect(() => {
    if (showEmail) email.current.focus();
    else if (restoreFocus.current) emailButton.current.focus();
  }, [showEmail]);

  function choose(method) {
    if (method === 'Email') {
      setStatus(preview);
      setShowEmail(true);
    } else if (method === 'Google') {
      setStatus('Google sign-in is not configured yet. Please continue with email.');
    } else {
      setStatus(method + ' sign-in is coming soon. Please continue with email.');
    }
  }

  return <>
    <header>
      <NavButton aria-label="KernelBench home" className="brand" href="/">
        <span><img alt="" src={mark} />KernelBench</span>
        <small>Kernel optimization workbench</small>
      </NavButton>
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
                  <div ref={googleButton} />
                  {providers.filter(method => method !== 'Google' || !googleReady).map(method => (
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
            <p className="home"><NavButton href="/agnes/">Sign in to Layer B</NavButton></p>
            <p className="home"><NavButton href="/workbench/">Open the local dashboard</NavButton></p>
          </div>
        </section>
      </div>
    </main>
  </>;
}
