const switches = document.querySelectorAll('.demo-switch button');

for (const button of switches) {
  button.addEventListener('click', () => {
    for (const option of switches) {
      const selected = option === button;
      option.setAttribute('aria-pressed', String(selected));
      document.getElementById(option.getAttribute('aria-controls')).hidden = !selected;
    }
  });
}

document.querySelector('#sign-in-form')?.addEventListener('submit', (event) => {
  event.preventDefault();
  // shortcut: preview feedback only, replace when the auth endpoint is ready
  document.querySelector('#auth-status').textContent = 'No email was sent. Authentication is unavailable in this preview.';
});

document.querySelector('header')?.addEventListener('click', ({ target }) => {
  const link = target.closest('a[href^="#"]');
  if (!link) return;
  for (const menu of link.closest('header').querySelectorAll('details[open]')) {
    menu.open = false;
  }
});
