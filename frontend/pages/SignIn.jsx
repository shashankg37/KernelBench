import { useEffect, useRef, useState } from 'react';

const preview = 'Frontend preview. Authentication is disconnected.';
const providers = ['Email', 'Google', 'GitHub', 'SSO'];
const mark = '/sign-in/mark.svg?v=kernel-mark';

export default function SignIn() {
  const [showEmail, setShowEmail] = useState(false);
  const [status, setStatus] = useState(preview);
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
      setStatus(method + ' sign-in is unavailable in this preview.');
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
          <ul className="workflow">
            <li>Compare outputs with PyTorch</li>
            <li>Measure runtime against a baseline</li>
            <li>Review the diff before approving</li>
          </ul>
        </aside>
        <section aria-labelledby={showEmail ? 'email-title' : 'title'} className="auth">
          <div className="view">
            <img alt="" className="mark" height="40" src={mark} width="40" />
            {showEmail ? (
              <form aria-describedby="auth-status" aria-labelledby="email-title" id="email-form" onSubmit={event => {
                event.preventDefault();
                event.currentTarget.reset();
                setStatus('No email was sent. Authentication is unavailable in this preview.');
              }}>
                <button className="back" type="button" onClick={() => {
                  restoreFocus.current = true;
                  setStatus(preview);
                  setShowEmail(false);
                }}><img alt="" src="/sign-in/back.svg" />Back</button>
                <h2 id="email-title">Continue with email</h2>
                <label htmlFor="email">Email address</label>
                <input ref={email} id="email" placeholder="you@example.com" required type="email" />
                <button className="primary" type="submit">Sign in</button>
              </form>
            ) : (
              <div id="methods">
                <h1 id="title">Sign in to KernelBench</h1>
                <div className="providers">
                  {providers.map(method => (
                    <button key={method} ref={method === 'Email' ? emailButton : null}
                      className={method === 'Email' ? 'primary' : undefined}
                      type="button" onClick={() => choose(method)}>
                      <img alt="" src={`/sign-in/${method.toLowerCase()}.svg`} />{method}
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
