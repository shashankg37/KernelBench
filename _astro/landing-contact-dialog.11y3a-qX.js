import{t as e}from"./fullstory.VslgIa2T.js";var t=`/api/landing-contact`,n=`website`,r=`form`,i=[`Yes`,`No`],a=[`AI Platform`,`AI Research`,`AI Infrastructure`,`Other`],o=[`Reserve a Cluster`,`On-Demand GPUs`,`Cloud Subscription`,`Upgrade or Add to Existing License`,`Other`],s=[`Less than 3 months`,`4-6 months`,`6-12 months`,`12+ months`,`Unsure or I don't know`],c=[{label:`Word of Mouth`,value:`Word of mouth`},{label:`Social`,value:`Social`},{label:`Advertising`,value:`Advertising`},{label:`AI Search`,value:`AI Search`},{label:`Online Search`,value:`Online Search`},{label:`Trade Show/Expo`,value:`Trade Show/Expo`},{label:`Webinar`,value:`Webinar`},{label:`Open Source`,value:`Open Source`},{label:`Other`,value:`Other`}],l=[`Sales`,`Partnerships`,`Technical Support`,`Billing/Account Support`,`Careers`,`Other`],u={firstname:{max:100,required:!0},lastname:{max:100,required:!0},email:{max:254,required:!0}};({...u}),c.map(e=>e.value),{...u};var d=[{name:`NVIDIA`,src:`/reference-media/usecase-logo-full-nvidia.svg`,height:`18px`},{name:`Cursor`,src:`/reference-media/cursor.svg`,height:`22px`},{name:`Cisco`,src:`/reference-media/usecase-logo-full-cisco.svg`,height:`30px`},{name:`Runway`,src:`/reference-media/usecase-logo-full-runway.svg`,height:`18px`},{name:`Supercell`,src:`/reference-media/supercell.svg`,height:`38px`},{name:`stability.ai`,src:`/reference-media/usecase-logo-full-stability.svg`,height:`20px`},{name:`Black Forest Labs`,src:`/reference-media/black-forest-labs.svg`,height:`30px`}],f=[{text:`See a demo on workloads like yours`,icon:`M10 16.5l6-4.5-6-4.5zM12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2m0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8`},{text:`Get GPU pricing and capacity`,icon:`M15 9H9v6h6zm-2 4h-2v-2h2zm8-2V9h-2V7c0-1.1-.9-2-2-2h-2V3h-2v2h-2V3H9v2H7c-1.1 0-2 .9-2 2v2H3v2h2v2H3v2h2v2c0 1.1.9 2 2 2h2v2h2v-2h2v2h2v-2h2c1.1 0 2-.9 2-2v-2h2v-2h-2v-2zm-4 6H7V7h10z`},{text:`Review security and compliance`,icon:`M12 1 3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5zm7 10c0 4.52-2.98 8.69-7 9.93-4.02-1.24-7-5.41-7-9.93V6.3l7-3.11zm-11.59.59L6 13l4 4 8-8-1.41-1.42L10 14.17z`}],p=e=>e.replace(/[&<>"]/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`})[e]??e),m=e=>e.map(e=>{let{label:t,value:n}=typeof e==`string`?{label:e,value:e}:e;return`<option value="${p(n)}">${p(t)}</option>`}).join(``),h=e=>i.map(t=>`<label><input type="radio" name="${e}" value="${p(t)}" required />${p(t)}</label>`).join(``),g=`<em>(optional)</em>`,_=e=>d.map(t=>`<img src="${p(t.src)}" alt="${e?p(t.name):``}" style="height: calc(${t.height} * 0.8)" decoding="async" />`).join(``),v=`
<button type="button" class="contact-close" aria-label="Close" data-contact-close>
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" fill="currentColor"/></svg>
</button>
<div class="contact-layout">
  <div class="contact-intro">
    <div class="contact-intro-content">
      <h2 id="landing-contact-title">Interested in building with Lightning?</h2>
      <p>Tell us what you need and weâll reach out.</p>
      <ul class="contact-points">
        ${f.map(({text:e,icon:t})=>`<li><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="${t}" fill="currentColor"/></svg>${p(e)}</li>`).join(``)}
      </ul>
    </div>
    <div class="contact-logos">
      <p>Trusted by 500,000+ devs and AI teams</p>
      <div class="contact-logo-row"><div class="contact-logo-track">${_(!0)}${_(!1)}</div></div>
    </div>
  </div>
  <div class="contact-panel">
    <form class="contact-form" action="${t}" method="post" data-contact-form>
      <!-- fs-exclude: FullStory records none of what visitors type; the submit and error stay visible. -->
      <div class="contact-row fs-exclude">
        <label><span>First name</span><input name="firstname" placeholder="Jane" autocomplete="given-name" maxlength="100" required /></label>
        <label><span>Last name</span><input name="lastname" placeholder="Doe" autocomplete="family-name" maxlength="100" required /></label>
      </div>
      <!-- Each fieldset holds one HubSpot form's own fields. The opener shows one and disables the
           other, so the hidden one is neither checked nor sent. -->
      <fieldset class="contact-fields fs-exclude" data-contact-fields="sales" disabled hidden>
        <!-- In the HubSpot form's order: company, then work email. -->
        <label><span>Company</span><input name="name" placeholder="Acme AI" autocomplete="organization" maxlength="200" required /></label>
        <label><span>Work email</span><input name="email" type="email" placeholder="you@company.com" autocomplete="email" maxlength="254" required /></label>
        <div class="contact-row">
          <label><span>Your area of focus</span><select name="area_of_focus" required><option value="" disabled selected>Select</option>${m(a)}</select></label>
          <label><span>Job title</span><input name="jobtitle" placeholder="CTO" autocomplete="organization-title" maxlength="200" required /></label>
        </div>
        <fieldset class="contact-choice"><legend>Are you requesting a demo?</legend>${h(`demo_requested`)}</fieldset>
        <label data-contact-when="demo_requested=Yes" hidden>
          <span>Demo request details ${g}</span>
          <input name="demo_request_detail" placeholder="The use case or functionality you're interested in" maxlength="2000" disabled />
        </label>
        <fieldset class="contact-choice"><legend>Are you requesting pricing information?</legend>${h(`pricing_requested`)}</fieldset>
        <label data-contact-when="pricing_requested=Yes" hidden>
          <span>What are your pricing questions related to? ${g}</span>
          <select name="pricing_request_detail" disabled><option value="" selected>Select</option>${m(o)}</select>
        </label>
        <label data-contact-when="pricing_requested=Yes" hidden>
          <span>Pricing details ${g}</span>
          <input name="pricing_request_other_detail" placeholder="The pricing information you're looking for" maxlength="2000" disabled />
        </label>
        <div class="contact-row">
          <label><span>Decision timeline ${g}</span><select name="decision_timeline"><option value="" selected>Select</option>${m(s)}</select></label>
          <label><span>How did you hear about us? ${g}</span><select name="how_did_you_hear_about_us_"><option value="" selected>Select</option>${m(c)}</select></label>
        </div>
      </fieldset>
      <fieldset class="contact-fields fs-exclude" data-contact-fields="contact">
        <div class="contact-row">
          <label><span>Work email</span><input name="email" type="email" placeholder="you@company.com" autocomplete="email" maxlength="254" required /></label>
          <label><span>Company ${g}</span><input name="name" placeholder="Acme AI" autocomplete="organization" maxlength="200" /></label>
        </div>
        <label><span>Inquiry type</span><select name="inquiry_type" required><option value="" disabled selected>Select</option>${m(l)}</select></label>
        <label><span>Comments</span><textarea name="message" rows="3" placeholder="Details about your inquiry" maxlength="2000" required></textarea></label>
      </fieldset>
      <input type="hidden" name="${r}" value="contact" />
      <label class="contact-honeypot" aria-hidden="true"><span>Leave this empty</span><input name="${n}" tabindex="-1" autocomplete="off" /></label>
      <p class="contact-error" role="alert" hidden data-contact-error>Something went wrong. Please try again.</p>
      <div class="contact-actions">
        <button type="submit" class="contact-submit" data-testid="landing-contact-submit">Submit</button>
      </div>
    </form>
    <div class="contact-done" hidden data-contact-done>
      <h2>Thanks, we'll be in touch</h2>
      <p>Someone from our team will reach out shortly.</p>
      <button type="button" class="contact-submit" data-contact-reset>Submit another inquiry</button>
    </div>
  </div>
</div>`;function y(n){n.innerHTML=v;let i=n.querySelector(`[data-contact-form]`),a=n.querySelector(`[data-contact-error]`),o=n.querySelector(`[data-contact-done]`),s=n.querySelector(`button[type=submit]`),c=()=>n.querySelector(`input[name=firstname]`)?.focus();n.addEventListener(`click`,e=>{let t=e.target;if(t instanceof Element){if(t.closest(`[data-contact-reset]`))m(),c();else if(t.closest(`[data-contact-close]`))n.close();else if(t===n){let t=n.getBoundingClientRect();e.clientX>=t.left&&e.clientX<=t.right&&e.clientY>=t.top&&e.clientY<=t.bottom||n.close()}}}),window.addEventListener(`keydown`,e=>{if(e.key!==`Tab`||!n.open)return;let t=[...n.querySelectorAll(`a[href], button:not([disabled]), input:not([tabindex="-1"]):not([type="hidden"]):not([disabled]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled])`)].filter(e=>!e.closest(`[hidden]`));if(!t.length)return;e.preventDefault(),e.stopImmediatePropagation();let r=t.indexOf(document.activeElement),i=e.shiftKey?-1:1;(r===-1?t.at(e.shiftKey?-1:0):t[(r+i+t.length)%t.length])?.focus()},!0);function l(e){let t=n.querySelector(`input[name=${r}]`);t&&(t.value=e);for(let t of n.querySelectorAll(`[data-contact-fields]`)){let n=t.dataset.contactFields===e;t.hidden=!n,t.disabled=!n}}let u=window.matchMedia(`(prefers-reduced-motion: reduce)`);function d(e=!1){if(i)for(let t of i.querySelectorAll(`[data-contact-when]`)){let[n,r]=(t.dataset.contactWhen??``).split(`=`),a=i.querySelector(`input[name=${n}]:checked`)?.value===r;for(let e of t.querySelectorAll(`input, select`))e.disabled=!a;if(a===(t.dataset.shown===`true`))continue;if(t.dataset.shown=String(a),t.getAnimations().forEach(e=>e.cancel()),!e||u.matches){t.hidden=!a;continue}t.hidden=!1;let o={height:`${t.scrollHeight}px`,marginTop:`0px`,opacity:1},s={height:`0px`,marginTop:`-16px`,opacity:0},c=t.animate(a?[s,o]:[o,s],{duration:200,easing:`cubic-bezier(0.2, 0, 0, 1)`,fill:`forwards`});t.style.overflow=`hidden`,c.onfinish=()=>{t.style.overflow=``,t.hidden=!a,c.cancel()}}}i?.addEventListener(`change`,()=>d(!0));let f=[...n.querySelectorAll(`select`)].map(p);i?.addEventListener(`reset`,()=>setTimeout(()=>f.forEach(e=>e())));function p(e,t){let r=[...e.options].filter(e=>e.value),i=[...e.options].find(e=>!e.value)?.text??`Select`,a=`contact-select-${t}`,o=document.createElement(`div`);o.className=`contact-select`;let s=document.createElement(`button`);s.type=`button`,s.className=`contact-select-trigger`,s.setAttribute(`role`,`combobox`),s.setAttribute(`aria-haspopup`,`listbox`),s.setAttribute(`aria-expanded`,`false`),s.setAttribute(`aria-controls`,a);let c=document.createElement(`span`);s.append(c),s.insertAdjacentHTML(`beforeend`,`<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M7 10l5 5 5-5z" fill="currentColor"/></svg>`);let l=document.createElement(`ul`);l.id=a,l.className=`contact-select-list`,l.setAttribute(`role`,`listbox`),l.tabIndex=-1,l.hidden=!0,l.setAttribute(`popover`,`manual`);let d=r.map((e,t)=>{let n=document.createElement(`li`);return n.id=`${a}-${t}`,n.setAttribute(`role`,`option`),n.textContent=e.text,l.append(n),n});e.before(o),o.append(s,e,l),e.classList.add(`contact-select-native`),e.tabIndex=-1,e.setAttribute(`aria-hidden`,`true`);let f=-1,p=e=>{f=Math.max(0,Math.min(d.length-1,e)),d.forEach((e,t)=>e.classList.toggle(`is-active`,t===f)),s.setAttribute(`aria-activedescendant`,d[f].id),d[f].scrollIntoView({block:`nearest`})},m=()=>{let e=s.getBoundingClientRect(),t=window.innerHeight-e.bottom-16,n=t<120;l.style.maxHeight=`${Math.min(300,n?e.top-16:t)}px`,l.style.minWidth=`${e.width}px`,l.style.left=`${e.left}px`,l.style.top=n?`${e.top-4-l.offsetHeight}px`:`${e.bottom+4}px`,l.style.transformOrigin=n?`bottom`:`top`},h=e=>l.animate([{opacity:0,transform:`scale(0.75, 0.5625)`},{opacity:1,transform:`none`}],{duration:u.matches?0:e?200:150,easing:`cubic-bezier(0.4, 0, 0.2, 1)`,direction:e?`normal`:`reverse`,fill:`forwards`}),g=!1,_=()=>{g||s.disabled||(g=!0,l.getAnimations().forEach(e=>e.cancel()),l.hidden=!1,`showPopover`in l&&!l.matches(`:popover-open`)&&l.showPopover(),m(),h(!0),s.setAttribute(`aria-expanded`,`true`),p(Math.max(0,e.selectedIndex-(e.options.length-r.length))),document.addEventListener(`pointerdown`,y,!0),window.addEventListener(`scroll`,m,!0),window.addEventListener(`resize`,m))},v=()=>{g&&(g=!1,l.getAnimations().forEach(e=>e.cancel()),h(!1).onfinish=()=>{`hidePopover`in l&&l.matches(`:popover-open`)&&l.hidePopover(),l.hidden=!0},s.setAttribute(`aria-expanded`,`false`),s.removeAttribute(`aria-activedescendant`),document.removeEventListener(`pointerdown`,y,!0),window.removeEventListener(`scroll`,m,!0),window.removeEventListener(`resize`,m))};n.addEventListener(`close`,v);let y=e=>{o.contains(e.target)||v()},b=t=>{e.value=r[t].value,e.dispatchEvent(new Event(`change`,{bubbles:!0})),x(),v(),s.focus()};function x(){let t=r.findIndex(t=>t.value===e.value);c.textContent=t===-1?i:r[t].text,s.classList.toggle(`is-empty`,t===-1),s.classList.remove(`is-invalid`),d.forEach((e,n)=>e.setAttribute(`aria-selected`,String(n===t))),s.disabled=e.disabled}return s.addEventListener(`click`,()=>g?v():_()),l.addEventListener(`click`,e=>{e.preventDefault();let t=d.indexOf(e.target.closest(`li`));t!==-1&&b(t)}),l.addEventListener(`pointermove`,e=>{let t=d.indexOf(e.target.closest(`li`));t!==-1&&t!==f&&p(t)}),s.addEventListener(`keydown`,e=>{let t=g;switch(e.key){case`ArrowDown`:case`ArrowUp`:e.preventDefault(),t?p(f+(e.key===`ArrowDown`?1:-1)):_();return;case`Home`:case`End`:if(!t)return;e.preventDefault(),p(e.key===`Home`?0:d.length-1);return;case`Enter`:case` `:e.preventDefault(),t?b(f):_();return;case`Escape`:if(!t)return;e.preventDefault(),v();return;case`Tab`:v();return}if(e.key.length===1&&!e.metaKey&&!e.ctrlKey&&!e.altKey){let n=e.key.toLowerCase(),r=t?f+1:0,i=[...d.slice(r),...d.slice(0,r)].find(e=>e.textContent?.toLowerCase().startsWith(n));if(!i)return;t||_(),p(d.indexOf(i))}}),e.addEventListener(`invalid`,()=>s.classList.add(`is-invalid`)),e.addEventListener(`focus`,()=>s.focus()),e.addEventListener(`change`,x),new MutationObserver(x).observe(e,{attributes:!0,attributeFilter:[`disabled`]}),x(),x}function m(){i&&o&&!o.hidden&&(i.reset(),d(),i.hidden=!1,o.hidden=!0)}return n.addEventListener(`close`,m),i?.addEventListener(`submit`,event=>{event.preventDefault();if(a){a.textContent=`Contact submission is unavailable in this local preview.`;a.hidden=false}}),e=>{l(e),n.open||n.showModal(),c()}}export{y as mountLandingContact};