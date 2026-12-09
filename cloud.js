// Cloud sync via Supabase. Signed out: boards live only in this browser.
// Signed in: boards load from and save to the user's own row (protected by row-level security).
(() => {
  'use strict';

  const SUPABASE_URL = 'https://wjxykhsegnwxjioakqeg.supabase.co';
  // Publishable key: safe to ship in a browser; row-level security limits each user to their own data.
  const SUPABASE_KEY = 'sb_publishable_3yHhbCU7jLYSrPXIG7Sxvw_dY3Wd_Tk';

  const $ = s => document.querySelector(s);
  const status = $('#syncStatus');
  const setStatus = (text, kind = '') => { status.textContent = text; status.className = 'sync ' + kind; };

  if (!window.supabase || !window.boardApp) { setStatus('Offline mode', 'warn'); return; }
  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  let user = null;      // signed-in user, or null
  let syncing = false;  // true once the cloud copy has been loaded for this user
  let timer = null;
  let dirty = false;

  // ---------- push local changes ----------
  async function push() {
    clearTimeout(timer); timer = null;
    if (!user || !syncing || !dirty) return;
    dirty = false;
    setStatus('Saving…');
    const { error } = await client.from('board_state').upsert({
      user_id: user.id, data: window.boardApp.getState(), updated_at: new Date().toISOString(),
    });
    if (error) {
      dirty = true;
      setStatus('Not saved, retrying…', 'warn');
      timer = setTimeout(push, 5000);
    } else if (!dirty) setStatus('Saved to cloud', 'ok');
  }
  window.onBoardsSaved = () => {
    if (!user || !syncing) return;
    dirty = true;
    setStatus('Saving…');
    clearTimeout(timer); timer = setTimeout(push, 600);
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) push(); });

  // ---------- sign in / out ----------
  async function onSignedIn(u) {
    if (user && user.id === u.id) return;
    user = u; syncing = false;
    renderAccount();
    setStatus('Loading…');
    const { data, error } = await client.from('board_state').select('data').eq('user_id', u.id).maybeSingle();
    if (error) { setStatus('Cloud unavailable, working locally', 'warn'); return; }
    if (data && data.data) {
      window.boardApp.load(data.data);       // cloud copy wins on sign-in
      syncing = true;
      setStatus('Saved to cloud', 'ok');
    } else {
      syncing = true; dirty = true;           // first sign-in: upload what's in this browser
      await push();
    }
  }
  function onSignedOut() {
    if (!user) return;
    user = null; syncing = false; dirty = false; clearTimeout(timer);
    window.boardApp.reset();                  // don't leave the signed-out user's boards on screen
    renderAccount();
    setStatus('Not signed in: saved in this browser only');
  }

  function renderAccount() {
    $('#accountEmail').textContent = user ? user.email : '';
    $('#signInBtn').hidden = !!user;
    $('#signOutBtn').hidden = !user;
  }

  // ---------- auth dialog ----------
  const dlg = $('#authModal');
  const msg = $('#authMsg');
  const open = () => { msg.textContent = ''; dlg.hidden = false; $('#authEmail').focus(); };
  const close = () => { dlg.hidden = true; $('#authPassword').value = ''; };

  async function submit(mode) {
    const email = $('#authEmail').value.trim();
    const password = $('#authPassword').value;
    if (!email || password.length < 6) { msg.textContent = 'Enter an email and a password of at least 6 characters.'; return; }
    msg.textContent = mode === 'up' ? 'Creating account…' : 'Signing in…';
    const res = mode === 'up'
      ? await client.auth.signUp({ email, password })
      : await client.auth.signInWithPassword({ email, password });
    if (res.error) { msg.textContent = res.error.message; return; }
    if (mode === 'up' && !res.data.session) {
      msg.textContent = 'Check your email to confirm your account, then sign in here.';
      return;
    }
    close();
  }

  $('#signInBtn').addEventListener('click', open);
  $('#signOutBtn').addEventListener('click', async () => { await push(); await client.auth.signOut(); });
  $('#authForm').addEventListener('submit', e => { e.preventDefault(); submit('in'); });
  $('#signUpBtn').addEventListener('click', () => submit('up'));
  $('#authClose').addEventListener('click', close);
  dlg.addEventListener('mousedown', e => { if (e.target === dlg) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !dlg.hidden) close(); });

  client.auth.onAuthStateChange((event, session) => {
    // Defer so Supabase's internal auth lock is released before we query.
    setTimeout(() => { if (session?.user) onSignedIn(session.user); else onSignedOut(); }, 0);
  });
  renderAccount();
  setStatus('Not signed in: saved in this browser only');
})();
