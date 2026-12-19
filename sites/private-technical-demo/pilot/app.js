(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const app = $('studio');
  const steps = ['Welcome', 'Restaurant profile', 'Contacts', 'Business identity', 'Brand voice',
    'Photo selection', 'Presence stack', 'Ordering', 'Review and confirm'];
  const fields = {
    name: 'Restaurant name', website: 'Website', contact: 'Contact name', email: 'Contact email',
    identity: 'What makes your restaurant special?', voice: 'How should your restaurant sound?',
    google: 'Google Business Profile', instagram: 'Instagram', facebook: 'Facebook Page',
    doordash: 'DoorDash', ubereats: 'Uber Eats', grubhub: 'Grubhub', ordering: 'Online ordering'
  };
  const channels = ['google', 'instagram', 'facebook', 'doordash', 'ubereats', 'grubhub'];
  const sample = {
    name: 'Juniper Table', website: 'https://juniper.example', contact: 'Olive Reed',
    email: 'olive@juniper.example', identity: 'A neighborhood pasta kitchen with a small seasonal menu.',
    voice: 'Warm, conversational and generous. Use plain language and short sentences.',
    google: 'Juniper Table', instagram: '@juniper.example', facebook: 'Juniper Table',
    doordash: 'Unavailable', ubereats: 'Unavailable', grubhub: 'Unavailable',
    ordering: 'https://juniper.example/order'
  };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[char]);
  let state, step = 0, profile = {}, file, preview, busy = false, editing = false;
  const team = () => state?.role === 'team';
  const btn = (action, label, secondary = false) =>
    `<button type="button" data-action="${action}"${secondary ? ' class="light"' : ''}>${label}</button>`;
  function error(message = '') {
    $('notice').textContent = message;
    $('notice').hidden = !message;
    if (message) $('notice').focus();
  }
  async function request(route, body) {
    const options = {cache:'no-store', credentials:'same-origin', mode:'same-origin', redirect:'error'};
    if (body) {
      const photo = route === 'photo';
      options.method = 'POST';
      options.headers = {'X-Pilot-Intent':'synthetic', 'Content-Type':photo ? body.type : 'application/json'};
      if (photo) options.headers['X-Pilot-Revision'] = String(state.revision);
      options.body = photo ? body : JSON.stringify(body);
    }
    let response;
    try { response = await fetch('/pilot/' + route, options); }
    catch { throw Error('Connection lost. Refresh to check the saved version before trying again.'); }
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || !['owner', 'team'].includes(data.role)) {
      throw Error(data?.error || 'The studio could not load. Check your sign-in and refresh.');
    }
    return data;
  }
  async function run(task) {
    if (busy) return;
    busy = true;
    error();
    $('refresh').disabled = true;
    app.inert = true;
    app.setAttribute('aria-busy', 'true');
    $('status').textContent = 'Updating workspace…';
    let failure;
    try { await task(); }
    catch (e) { failure = e.message || 'Something went wrong. Refresh to check the latest version.'; }
    finally {
      $('status').textContent = '';
      app.inert = false;
      app.setAttribute('aria-busy', 'false');
      $('refresh').disabled = false;
      busy = false;
    }
    if (failure) {
      if (!state) {
        $('refresh').hidden = false;
        app.innerHTML = '<h1>Workspace unavailable</h1><p>Sign in and reopen the private link.</p>';
      }
      error(failure);
    } else focusTitle();
  }
  function focusTitle() {
    app.querySelector('h1')?.focus({preventScroll:true});
    window.scrollTo(0, 0);
  }
  function clearPhoto() {
    if (preview) URL.revokeObjectURL(preview);
    file = preview = undefined;
  }
  function display(next) {
    state = next;
    editing = false;
    $('role').textContent = team() ? 'Team reviewer' : 'Owner';
    $('refresh').hidden = false;
    if (team()) { clearPhoto(); profile = {}; }
    if (state.stage === 'empty' && !team()) wizard(0);
    else dashboard();
  }
  function input(key, hint = '', type = 'text') {
    const value = escape(profile[key]);
    const max = ({name:160, contact:160, email:320, identity:1000, voice:1000})[key] || 500;
    const attr = `id="${key}" data-field="${key}" required maxlength="${max}" placeholder="${escape(hint)}"`;
    return `<div class="field"><label for="${key}">${fields[key]}</label>${type === 'area'
      ? `<textarea ${attr} rows="5">${value}</textarea>`
      : `<input ${attr} type="${type}" value="${value}">`}</div>`;
  }
  function channel(key) {
    const missing = profile[key] === 'Unavailable';
    return `<div class="channel"><label for="${key}">${fields[key]}</label>
      <input data-field="${key}" id="${key}" required maxlength="500" placeholder="${key === 'ordering' ? 'Link or ordering method' : 'Profile link or handle'}"
        value="${missing ? '' : escape(profile[key])}" ${missing ? 'disabled' : ''}>
      <label class="tick"><input type="checkbox" data-missing="${key}" ${missing ? 'checked' : ''}>Unavailable</label></div>`;
  }
  function summary(source) {
    return `<dl>${Object.entries(fields).map(([key,label]) =>
      `<div><dt>${key === 'identity' ? 'Business identity' : key === 'voice' ? 'Brand voice' : label}</dt><dd>${escape(source[key] || 'Unavailable')}</dd></div>`).join('')}</dl>`;
  }
  function photoView() {
    if (file) return `<img src="${escape(preview)}" alt="Selected photo preview"><p class="fine">${escape(file.name)} · Selected only, awaiting upload</p>`;
    if (state.photo) return `<img src="/pilot/photo?v=${encodeURIComponent(state.revision)}" alt="Saved restaurant photo">
      <p class="fine">Saved privately · ${escape(state.photo.width)} × ${escape(state.photo.height)} px</p>`;
    return '';
  }
  function chooser() {
    return `<div class="picker"><label for="photo">Choose a demonstration photo</label>
      <input type="file" id="photo" accept="image/jpeg,image/png,image/webp" aria-describedby="photo-help">
      <small id="photo-help">JPEG, PNG or WebP · Up to 5 MiB and 24 megapixels</small></div>
      <div id="preview">${photoView()}</div>
      <button type="button" data-action="clear" id="clear" class="text" ${file ? '' : 'hidden'}>Clear selection</button>`;
  }
  function contents() {
    switch (step) {
      case 1: return '<p>Enter a fictional restaurant and its website. Both are required.</p>' +
        input('name','Juniper Table') + input('website','https://juniper.example','url');
      case 2: return '<p>Use an invented contact. No email will be sent.</p>' +
        input('contact','Olive Reed') + input('email','olive@juniper.example','email');
      case 3: return '<p>Describe the menu, setting or people you serve. Include only details you want in the draft.</p>' +
        input('identity','A small pasta kitchen with a changing seasonal menu.','area');
      case 4: return '<p>Give the writer a tone and a few words to use or avoid.</p>' +
        input('voice','Friendly and direct. Invite guests in without making big promises.','area');
      case 5: return '<p>Choose a photo now or after confirmation. Selection stays on this device until you upload it.</p>' + chooser();
      case 6: return '<p>Enter a fictional profile for each channel or mark it unavailable.</p><div class="channels">' +
        channels.map(channel).join('') + '</div>' + btn('missing','Mark remaining unavailable',true);
      case 7: return '<p>How would a guest place an order? This will not connect an ordering service.</p>' + channel('ordering');
      case 8: return `<p>Check your details. Confirmation saves this profile privately. Uploading a photo is a separate step.</p>
        ${summary(profile)}<p><strong>Photo</strong> · ${file ? escape(file.name) + ' (pending upload)' : state.photo ? 'Keep saved photo' : 'Choose later'}</p>
        ${state.draft ? '<p class="callout">Saving changes will start a new review and replace the current draft.</p>' : ''}`;
    }
  }
  function wizard(n) {
    step = n;
    error();
    $('refresh').hidden = n > 0;
    if (n === 0) {
      app.textContent = '';
      app.appendChild($('welcome').content.cloneNode(true));
    } else {
      app.innerHTML = `<div class="split">
        <nav aria-label="Restaurant setup"><p class="eyebrow">Restaurant setup</p>
          <ol>${steps.map((name,i) => `<li ${i === step ? 'aria-current="step"' : ''}>
          <button data-step="${i}" type="button" ${i >= step || (i === 0 && editing) ? 'disabled' : ''}>
          <span>${i < step ? '✓' : i+1}</span>${name}</button></li>`).join('')}</ol>
        </nav>
        <form id="setup" autocomplete="off" class="paper">
          <p class="eyebrow">Step ${step+1} of ${steps.length}</p>
          <h1 tabindex="-1">${steps[step]}</h1>${contents()}
          <div class="actions bottom">
            ${btn('back', step === 1 && editing ? 'Cancel edit' : 'Back',true)}
            <button type="submit">${step === 8 ? 'Confirm profile' : 'Continue'}</button>
          </div>
        </form></div>`;
    }
    focusTitle();
  }

  function dashboard() {
    const {stage, draft, feedback, revision, photo, profile: saved} = state;
    const reviewing = team();
    if (!saved) {
      app.innerHTML = '<section class="paper"><p class="eyebrow">Team studio</p><h1 tabindex="-1">Waiting for a restaurant</h1><p>Refresh after the Owner sends a draft for review.</p></section>';
      return;
    }
    const canEdit = !reviewing && stage !== 'review';
    const labels = {profile:'Profile confirmed', photo:'Photo received', review:'In Team review', changes:'Changes requested', ready:'Ready'};
    const heading = {profile:'Add your photo', photo:'Prepare your draft', review:'Review the draft', changes:'A revision is needed', ready:'Ready to download'};
    const prepare = canEdit && ['photo','changes'].includes(stage);
    const controls = reviewing
      ? (stage === 'review' ? `<form id="decision"><label for="feedback">Reviewer feedback</label>
          <textarea id="feedback" rows="3" maxlength="2000" placeholder="Required when requesting changes"></textarea>
          <div class="actions">${btn('changes','Request changes',true)}${btn('approve','Approve')}</div>
          <p class="fine">Approval allows a private download only.</p></form>`
        : '<p>Refresh for the next Owner submission.</p>')
      : `${stage === 'review' ? '<p>Awaiting a Team decision. The reviewer uses the private link from the pilot terminal. Refresh here to see the result.</p>' : ''}
        ${prepare ? `<p>Prepare a simulated draft and send it to the Team for review. It stays inside this pilot.</p>
          <button id="prepare" type="button" data-action="prepare" ${file ? 'disabled' : ''}>${stage === 'changes' ? 'Resubmit for review' : 'Prepare draft'}</button>` : ''}
        ${stage === 'ready' ? '<p>Team approved this version. Download a private JSON package with the saved photo and copy.</p><a href="/pilot/package" class="primary" download="veroxa-package.json">Download package</a>' : ''}`;
    app.innerHTML = `<div class="headline"><div><p class="eyebrow">${reviewing ? 'Team review' : 'Owner studio'} · Revision ${escape(revision)}</p>
      <h1 tabindex="-1">${escape(saved.name)}</h1></div><span class="badge">${escape(labels[stage])}</span></div>
      <div class="cards${stage === 'ready' && !reviewing ? ' approved' : ''}">
        <section class="paper"><p class="eyebrow">Restaurant photo</p>
          ${canEdit ? `${photo ? '<p>Choose a replacement only if you want to start a new draft.</p>' : '<p>Your profile is saved. Upload your photo to continue.</p>'}
            ${chooser()}<div class="actions"><button type="button" data-action="upload" id="upload" ${file ? '' : 'disabled'}>${photo ? 'Replace photo' : 'Upload photo'}</button></div>`
          : photoView() || '<p>Waiting for the Owner to upload a photo.</p>'}
        </section>
        <section class="paper"><p class="eyebrow">Private creative review</p>
          <h2>${reviewing && stage !== 'review' ? escape(labels[stage]) : heading[stage]}</h2>
          ${stage === 'profile' && !reviewing ? '<p>Upload a photo first. You can then prepare a simulated caption and image description.</p>' : ''}
          ${feedback ? `<div class="callout"><strong>Team feedback</strong><p>${escape(feedback)}</p></div>` : ''}
          ${draft ? `<p class="fine">Simulated AI draft · Check every detail</p>
            <h3>Caption</h3><p class="copy">${escape(draft.caption)}</p>
            <h3>Alt text</h3><p class="copy">${escape(draft.altText)}</p>` : ''}
          ${controls}
        </section>
      </div>
      <section class="paper saved">
        <details><summary>Restaurant profile</summary>${summary(saved)}</details>
        ${canEdit ? btn('edit','Edit profile',true) : ''}
      </section>`;
  }
  function select(value) {
    clearPhoto();
    error();
    if (value) {
      if (!['image/jpeg','image/png','image/webp'].includes(value.type) || value.size === 0 || value.size > 5 * 1024 * 1024) {
        $('photo').value = '';
        error('Choose a JPEG, PNG or WebP image up to 5 MiB.');
      } else {
        file = value;
        preview = URL.createObjectURL(file);
      }
    } else $('photo').value = '';
    $('preview').innerHTML = photoView();
    $('clear').hidden = !file;
    if ($('upload')) $('upload').disabled = !file;
    if ($('prepare')) $('prepare').disabled = Boolean(file);
  }
  app.addEventListener('change', event => {
    const el = event.target;
    if (el.id === 'photo') select(el.files[0]);
    const id = el.dataset.missing;
    if (id) {
      $(id).disabled = el.checked;
      $(id).value = el.checked ? '' : $(id).value;
      profile[id] = el.checked ? 'Unavailable' : $(id).value;
    }
  });
  app.addEventListener('input', event => {
    const el = event.target;
    el.setCustomValidity('');
    if (el.dataset.field) profile[el.dataset.field] = el.value;
  });
  app.addEventListener('submit', event => {
    event.preventDefault();
    if (busy || event.target.id !== 'setup') return;
    for (const el of app.querySelectorAll('[data-field]:enabled')) {
      const value = el.value.trim();
      if (!value) el.setCustomValidity('Enter a value to continue.');
      else if (el.id === 'website' && !/^https?:\/\/[^/\s]+/i.test(value)) {
        el.setCustomValidity('Use a website starting with https:// or http://.');
      }
      if (!el.reportValidity()) return;
      profile[el.dataset.field] = value;
    }
    if (step < 8) return wizard(step + 1);
    run(async () => {
      const next = await request('profile', {profile:{...profile, confirmed:true}, revision:state.revision});
      display(next);
    });
  });
  app.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (busy || !button || button.disabled) return;
    if (button.dataset.step) return wizard(Number(button.dataset.step));
    const action = button.dataset.action;
    switch (action) {
      case 'sample': profile = {...sample}; return wizard(1);
      case 'start': return wizard(1);
      case 'back':
        if (step === 1 && editing) { display(state); focusTitle(); return; }
        return wizard(step-1);
      case 'edit': profile = {...state.profile}; editing = true; return wizard(1);
      case 'missing':
        for (const key of channels) {
          if (!$(key).value.trim() && !$(key).disabled) app.querySelector(`[data-missing="${key}"]`).click();
        }
        return;
      case 'clear': return select(null);
      case 'upload':
        if (!file) return;
        if (state.photo && !window.confirm('Replace the saved photo and start a new draft? Any current approval will end.')) return;
        return run(async () => {
          const next = await request('photo', file);
          clearPhoto();
          display(next);
        });
      case 'prepare':
        if (!file) return run(async () => display(await request('prepare', {revision:state.revision})));
        return;
      case 'approve':
      case 'changes': {
        const feedback = $('feedback').value.trim();
        if (action === 'changes' && !feedback) {
          $('feedback').setCustomValidity('Describe the changes you need.');
          $('feedback').reportValidity();
          return;
        }
        return run(async () => display(await request('review', {revision:state.revision, decision:action, feedback})));
      }
    }
  });
  $('refresh').addEventListener('click', () => run(async () => display(await request('state'))));
  // The invite is used once and never stored in browser storage or a request URL.
  const invite = new URLSearchParams(location.hash.slice(1));
  if (location.hash) history.replaceState(null, '', '/pilot');
  const enter = () => {
    const body = invite.has('team') ? {token:invite.get('team')} : null;
    invite.delete('team');
    return run(async () => display(await request(body ? 'team' : 'state', body)));
  };
  enter();
})();
