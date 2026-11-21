/*
 * FUTXPERFORM CV Generator: portal launch (issue #164, plan 0112).
 *
 * Strictly backward compatible: this file only defines window.FXPCvPortalLaunch. It does nothing on its own. The editor calls it only when the URL has
 * #portal-launch AND the tab has a window.opener (isLaunch). Without that, there are no listeners, no DOM changes, no localStorage change and no network call,
 * and the plain page and the legacy ?cv= loader behave exactly as before.
 *
 * In portal mode the editor keeps its data in memory only (the patch in live-editor.patched.html skips the localStorage save, restore and reset). This module:
 *   1. posts { type: "cv-ready" } to the opener (to the known portal origins only) and waits up to 5 s for { type: "cv-token", token, env },
 *      accepting it only when event.source is the opener and event.origin is the portal origin named by env;
 *   2. sends the token to <portal>/api/cv-generator/data (POST, JSON, no cookies);
 *   3. builds editor data from the answer alone (no sample defaults: a blank stays blank);
 *   4. fetches the signed photo, downscales it to at most 1200 px JPEG, then hands the data to the editor;
 * then shows a warning bar listing each blank required field, highlights those inputs, and clears each highlight once filled.
 * On any error the editor is cleared and a message asks the admin to open the generator again. Every step is in try/catch: an error here never breaks the editor.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FXPCvPortalLaunch = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var HASH = '#portal-launch';
  var PORTALS = {
    production: 'https://portal-production.futxperform1.workers.dev',
    staging: 'https://portal-staging.futxperform1.workers.dev'
  };
  var WAIT_MS = 5000;
  var PHOTO_MAX = 1200;
  var MESSAGES = {
    expired: 'This link expired. Open the generator again from the portal.',
    timeout: "Couldn't load the player. Open the generator again from the portal."
  };
  var LIMITS = { languages: 3, clubs: 10, achievements: 3, references: 3 };
  var REQUIRED = ['name', 'position', 'summary', 'personal.dob', 'personal.pob', 'personal.passport', 'personal.height', 'personal.foot', 'contact.phone', 'contact.email'];
  var LABELS = {
    name: 'Player name', position: 'Position', summary: 'Profile summary', photo: 'Photo',
    'personal.dob': 'Date of birth', 'personal.pob': 'Place of birth', 'personal.passport': 'Passport or nationality', 'personal.height': 'Height',
    'personal.foot': 'Preferred foot', 'contact.phone': 'Phone', 'contact.email': 'Email'
  };

  function isLaunch(win) {
    try { return Boolean(win && win.location && win.location.hash === HASH && win.opener); } catch (error) { return false; }
  }

  var str = function (value) { return value === null || value === undefined ? '' : String(value).trim(); };
  var list = function (value) { return Array.isArray(value) ? value : []; };
  var level = function (value) { var n = Number(value); return value !== null && value !== '' && n >= 1 && n <= 5 && Math.round(n) === n ? n : null; };

  /** Editor data with every player field blank. Brand and photo crop take the generator's fixed defaults. */
  function blankData(defaults) {
    var brand = (defaults && defaults.brand) || {};
    return {
      name: '', position: '', summary: '',
      personal: { dob: '', pob: '', passport: '', currentClub: '', height: '', weight: '', foot: '' },
      contact: { phone: '', email: '' },
      brand: { website: str(brand.website) || 'futxperform.com', email: str(brand.email) || 'support@futxperform.com' },
      achievementTitle: '', skills: [], languages: [], clubs: [], achievements: [], references: [],
      photo: '', photoX: 50, photoY: 50, photoZoom: 1
    };
  }

  /** Editor data from the portal's `data` alone: no normalizeData() sample defaults. A language with no level keeps level null. A blank current club shows "Free Agent". */
  function buildEditorData(defaults, payload) {
    var source = (payload && payload.data) || {}, personal = source.personal || {}, contact = source.contact || {};
    var data = blankData(defaults);
    data.name = str(source.name); data.position = str(source.position); data.summary = str(source.summary);
    ['dob', 'pob', 'passport', 'currentClub', 'height', 'weight', 'foot'].forEach(function (key) { data.personal[key] = str(personal[key]); });
    if (!data.personal.currentClub) data.personal.currentClub = 'Free Agent';
    data.contact.phone = str(contact.phone); data.contact.email = str(contact.email);
    data.achievementTitle = str(source.achievementTitle);
    data.achievements = list(source.achievements).slice(0, LIMITS.achievements).map(str);
    data.clubs = list(source.clubs).slice(0, LIMITS.clubs).map(function (club) { club = club || {}; return { name: str(club.name), country: str(club.country), years: str(club.years) }; });
    data.languages = list(source.languages).slice(0, LIMITS.languages).map(function (item) { item = item || {}; return { name: str(item.name), level: level(item.level) }; });
    data.references = list(source.references).slice(0, LIMITS.references).map(function (item) { item = item || {}; return { name: str(item.name), role: str(item.role), phone: str(item.phone), email: str(item.email) }; });
    return data;
  }

  var at = function (object, path) { return path.split('.').reduce(function (value, key) { return value && value[key]; }, object); };

  /** The blank required paths of the editor data, as the portal names them (for example `summary` or `languages.0.level`). */
  function missingPaths(data) {
    var missing = REQUIRED.filter(function (path) { return !str(at(data, path)); });
    list(data.clubs).forEach(function (club, index) { ['name', 'country', 'years'].forEach(function (key) { if (!str(club && club[key])) missing.push('clubs.' + index + '.' + key); }); });
    list(data.languages).forEach(function (item, index) { if (!str(item && item.name)) missing.push('languages.' + index + '.name'); if (level(item && item.level) === null) missing.push('languages.' + index + '.level'); });
    if (!list(data.clubs).length) missing.push('clubs.0.name');
    if (!list(data.languages).length) missing.push('languages.0.name');
    if (!data.photo) missing.push('photo');
    return missing;
  }

  function label(path) {
    if (LABELS[path]) return LABELS[path];
    var parts = path.split('.');
    if (parts[0] === 'clubs') return 'Club ' + (Number(parts[1]) + 1) + ' ' + ({ name: 'name', country: 'country', years: 'years' })[parts[2]];
    if (parts[0] === 'languages') return 'Language ' + (Number(parts[1]) + 1) + ' ' + parts[2];
    return path;
  }

  /** The input of a path in the editor: data-bind fields, the repeater rows, and the photo input. */
  function selectorOf(path) {
    var parts = path.split('.');
    if (path === 'photo') return '#fxpPhotoInput';
    if (parts[0] === 'clubs') return '[data-club-field="' + parts[2] + '"][data-index="' + Number(parts[1]) + '"]';
    if (parts[0] === 'languages') return '[data-language-field="' + parts[2] + '"][data-index="' + Number(parts[1]) + '"]';
    return '[data-bind="' + path + '"]';
  }

  /** The photo from its signed URL, downscaled to at most 1200 px, as a JPEG data URL. The URL must be the portal's photo route. */
  function loadPhoto(win, portal, url) {
    if (typeof url !== 'string' || url.indexOf(portal + '/api/cv-generator/photo/') !== 0) return Promise.resolve('');
    return win.fetch(url, { credentials: 'omit', cache: 'no-store' }).then(function (response) {
      if (!response.ok) throw new Error('photo ' + response.status);
      return response.blob();
    }).then(function (blob) {
      return new Promise(function (resolve, reject) {
        var image = new win.Image(), objectUrl = win.URL.createObjectURL(blob);
        image.onload = function () {
          try {
            var scale = Math.min(1, PHOTO_MAX / Math.max(image.naturalWidth, image.naturalHeight));
            var canvas = win.document.createElement('canvas');
            canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(image.naturalHeight * scale);
            canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/jpeg', 0.9));
          } catch (error) { reject(error); } finally { win.URL.revokeObjectURL(objectUrl); }
        };
        image.onerror = function () { win.URL.revokeObjectURL(objectUrl); reject(new Error('photo decode')); };
        image.src = objectUrl;
      });
    });
  }

  /** The bar above the editor: the warning list, the About me note for the summary, or an error. Text only (no HTML from the payload). */
  function bar(win, root) {
    var element = win.document.createElement('div');
    element.setAttribute('role', 'status');
    element.className = 'fxp-portal-bar';
    element.style.cssText = 'margin:0 0 12px;padding:12px 14px;border-radius:8px;border:1px solid #d97706;background:#fffbeb;color:#1f2937;font:14px/1.45 system-ui,sans-serif;';
    root.insertBefore(element, root.firstChild);
    return {
      error: function (message) { element.setAttribute('role', 'alert'); element.style.borderColor = '#b91c1c'; element.style.background = '#fef2f2'; element.textContent = message; },
      show: function (missing, aboutMe) {
        element.textContent = '';
        var title = win.document.createElement('strong');
        title.textContent = missing.length ? 'Loaded from the portal. Fill in the blank required fields: ' + missing.map(label).join(', ') + '.' : 'Loaded from the portal. Every required field is filled in.';
        element.appendChild(title);
        if (aboutMe) {
          var note = win.document.createElement('p');
          note.style.cssText = 'margin:8px 0 0;white-space:pre-wrap;';
          note.textContent = 'About me, from the player (write the profile summary from this): ' + aboutMe;
          element.appendChild(note);
        }
      }
    };
  }

  /**
   * Runs portal mode. `hooks`: { win, root, defaults, setData(data), getData() }. setData must render the editor and bind its inputs.
   * The editor starts cleared (blankData) before this runs, so a previous player's draft never shows.
   */
  function start(hooks) {
    var win = hooks.win, root = hooks.root, opener = win.opener, done = false, timer = null, notice = null, aboutMe = '';
    var clear = function () { try { hooks.setData(blankData(hooks.defaults)); } catch (error) { win.console && win.console.warn(error); } };
    var say = function () { if (!notice) notice = bar(win, root); return notice; };
    var fail = function (message) { clear(); try { say().error(message); } catch (error) { win.console && win.console.warn(error); } };
    function highlight() {
      try {
        var data = hooks.getData(), missing = missingPaths(data);
        root.querySelectorAll('[data-portal-missing]').forEach(function (element) { element.removeAttribute('data-portal-missing'); element.style.outline = ''; element.style.outlineOffset = ''; });
        missing.forEach(function (path) {
          var element = root.querySelector(selectorOf(path));
          if (!element) return;
          element.setAttribute('data-portal-missing', 'true'); element.style.outline = '2px solid #d97706'; element.style.outlineOffset = '1px';
        });
        list(data.languages).forEach(function (item, index) {
          var select = root.querySelector(selectorOf('languages.' + index + '.level'));
          if (select && level(item && item.level) === null) select.selectedIndex = -1;
        });
        say().show(missing, aboutMe);
      } catch (error) { win.console && win.console.warn(error); }
    }
    function receive(event) {
      try {
        if (done || event.source !== opener) return;
        var message = event.data || {}, portal = PORTALS[message.env];
        if (message.type !== 'cv-token' || !portal || event.origin !== portal || typeof message.token !== 'string') return;
        done = true; win.removeEventListener('message', receive); win.clearTimeout(timer);
        win.fetch(portal + '/api/cv-generator/data', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: message.token }), credentials: 'omit', cache: 'no-store' })
          .then(function (response) { if (!response.ok) throw new Error('data ' + response.status); return response.json(); })
          .then(function (payload) {
            var data = buildEditorData(hooks.defaults, payload);
            aboutMe = str(payload && payload.aboutMe);
            return loadPhoto(win, portal, payload && payload.photo).catch(function () { return ''; }).then(function (photo) { data.photo = photo; return data; });
          })
          .then(function (data) {
            hooks.setData(data);
            highlight();
            root.addEventListener('input', highlight);
            root.addEventListener('change', highlight);
            root.addEventListener('click', function () { win.setTimeout(highlight, 0); });
          })
          .catch(function () { fail(MESSAGES.expired); });
      } catch (error) { fail(MESSAGES.expired); }
    }
    try {
      clear();
      win.addEventListener('message', receive);
      timer = win.setTimeout(function () { if (done) return; done = true; win.removeEventListener('message', receive); fail(MESSAGES.timeout); }, WAIT_MS);
      Object.keys(PORTALS).forEach(function (env) { try { opener.postMessage({ type: 'cv-ready' }, PORTALS[env]); } catch (error) { /* another origin: dropped */ } });
    } catch (error) { fail(MESSAGES.timeout); }
  }

  return { HASH: HASH, PORTALS: PORTALS, WAIT_MS: WAIT_MS, MESSAGES: MESSAGES, isLaunch: isLaunch, blankData: blankData, buildEditorData: buildEditorData, missingPaths: missingPaths, selectorOf: selectorOf, start: start };
});
