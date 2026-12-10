const methods = document.getElementById('methods');
const emailForm = document.getElementById('email-form');
const email = document.getElementById('email');
const status = document.getElementById('auth-status');
const auth = document.querySelector('.auth');
const emailButton = methods.querySelector('[data-method="Email"]');
const previewStatus = status.textContent;

methods.addEventListener('click', ({ target }) => {
  const method = target.closest('[data-method]')?.dataset.method;
  if (!method) return;
  if (method === 'Email') {
    methods.hidden = true;
    emailForm.hidden = false;
    auth.setAttribute('aria-labelledby', 'email-title');
    status.textContent = previewStatus;
    email.focus();
    return;
  }
  status.textContent = method + ' sign-in is unavailable in this preview.';
});

document.getElementById('back').addEventListener('click', () => {
  emailForm.reset();
  emailForm.hidden = true;
  methods.hidden = false;
  auth.setAttribute('aria-labelledby', 'title');
  status.textContent = previewStatus;
  emailButton.focus();
});

emailForm.addEventListener('submit', (event) => {
  event.preventDefault();
  // shortcut: preview feedback only, replace when authentication is connected.
  emailForm.reset();
  status.textContent = 'No email was sent. Authentication is unavailable in this preview.';
});

const logoNames = ['usecase-logo-full-nvidia', 'cursor', 'usecase-logo-full-cisco', 'usecase-logo-full-runway', 'supercell', 'usecase-logo-full-stability', 'black-forest-labs'];
const track = document.createElement('div');
track.className = 'logo-track';
for (const name of [...logoNames, ...logoNames]) {
  const logo = new Image();
  logo.src = '/reference-media/' + name + '.svg';
  logo.alt = '';
  track.append(logo);
}
document.querySelector('.logos').append(track);
