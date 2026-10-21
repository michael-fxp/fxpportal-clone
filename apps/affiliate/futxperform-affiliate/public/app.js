const app=document.querySelector('#app');
installPasswordVisibility(app);

function installPasswordVisibility(root){
  const icon=visible=>visible
    ?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 10.7a2 2 0 002.7 2.7M9.9 4.2A10.7 10.7 0 0112 4c5.5 0 9 5.4 9 5.4a15 15 0 01-2.1 2.6M6.6 6.6C4.4 8 3 10 3 10s3.5 5.4 9 5.4c1 0 2-.2 2.9-.5"/></svg>'
    :'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12s3.5-5.5 9-5.5 9 5.5 9 5.5-3.5 5.5-9 5.5S3 12 3 12z"/><circle cx="12" cy="12" r="2.5"/></svg>';
  const enhance=scope=>scope?.querySelectorAll?.('input[type="password"]:not([data-password-visibility])').forEach(input=>{
    input.dataset.passwordVisibility='true';
    const wrap=document.createElement('span');
    wrap.className='password-input-wrap';
    input.before(wrap);
    wrap.append(input);
    const button=document.createElement('button');
    button.type='button';
    button.className='password-visibility-toggle';
    button.setAttribute('aria-label','Show password');
    button.setAttribute('aria-pressed','false');
    button.title='Show password';
    button.innerHTML=icon(false);
    button.addEventListener('click',()=>{
      const visible=input.type==='password';
      input.type=visible?'text':'password';
      const label=visible?'Hide password':'Show password';
      button.setAttribute('aria-label',label);
      button.setAttribute('aria-pressed',String(visible));
      button.title=label;
      button.innerHTML=icon(visible);
      input.focus({preventScroll:true});
    });
    wrap.append(button);
  });
  enhance(root);
  new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(node=>{
    if(node.nodeType===1) enhance(node.matches?.('input[type="password"]')?node.parentElement:node);
  }))).observe(root,{childList:true,subtree:true});
}
try{
  localStorage.removeItem('fxp-theme');
}catch{}

document.body.classList.remove('fxp-light');

const BRAND_LOGO_URL='https://cdn.shopify.com/s/files/1/0556/3252/7705/files/futxperform_logo.png?v=1744855527';
const ROLE_TABS={
  client:['dashboard','calendar','sixth-week','notes','payments','tasks','player-activity','attendance','eod','weekly-report','files','vault','access'],
  admin:['dashboard','calendar','sixth-week','notes','tasks','projects','player-activity','payments','attendance','eod','weekly-report','files','vault','access','audit','maintenance'],
  staff:['dashboard','tasks','projects','player-activity','notes','attendance','eod','weekly-report','files'],
  trainee:['dashboard','tasks','projects','files','weekly-report','attendance','eod','notes']};
const LABELS={dashboard:'Dashboard',calendar:'Jaden Calendar','sixth-week':'6th-Week Calls',payments:'Payment Reminders',tasks:'Tasks','player-activity':'Player Activity',files:'Files',projects:'Projects',attendance:'Attendance',vault:'Passwords',access:'Access',audit:'Task & Audit History',maintenance:'Maintenance',notes:'Notes',meetings:'Meetings','weekly-report':'Weekly Report',eod:'EOD Reports'};
const state={bootstrap:null,tab:'dashboard',viewAs:null,calendarDate:new Date(),playerActivityTab:'signed',playerSearch:'',projectId:null};
const messengerState={open:false,userId:null,userName:'',userOnline:false,socket:null};
boot();
window.addEventListener('popstate',()=>{const pid=new URL(location.href).searchParams.get('project');state.projectId=pid;state.tab=pid?'projects':state.tab;state.bootstrap&&renderShell();});

async function boot(){
  const resetToken=new URL(location.href).searchParams.get('reset');

  if(resetToken){
    renderLogin('reset-password',{token:resetToken});
    return;
  }

  try{
    state.bootstrap=await api('/api/bootstrap');
    const pid=new URL(location.href).searchParams.get('project');
    if(pid){state.projectId=pid;state.tab='projects';}
    renderShell();
  }catch{
    renderLogin();
  }
}

function clearPasswordResetUrl(){
  const clean=new URL(location.href);
  clean.searchParams.delete('reset');
  history.replaceState({},'',`${clean.pathname}${clean.search}${clean.hash}`);
}

function renderLogin(step='login',info={}){
  destroyMessengerChat();

  const resetSuccess=info.resetSuccess
    ?'<p class="success-text">Password updated. Sign in with your new password.</p>'
    :'';

  const loginView=`
    <h2>Sign in</h2>
    <p class="muted">Use the email address listed in Futxperform Email Access.</p>
    ${resetSuccess}
    <form id="login-form">
      <div class="field">
        <label>Email address</label>
        <input id="login-email" type="email" autocomplete="username" required>
      </div>
      <div class="field">
        <label>Password</label>
        <input id="login-password" type="password" autocomplete="current-password" required>
      </div>
      <button class="primary-btn full">Sign in</button>
    </form>
    <div class="login-help">
      <button class="login-link" id="forgot-password" type="button">Forgot password?</button>
    </div>`;

  const passwordView=`
    <h2>Create your password</h2>
    <p class="muted">Welcome${info.displayName?`, <strong>${esc(info.displayName)}</strong>`:''}. This is your first login. Create your personal password to continue.</p>
    <form id="set-password-form">
      <div class="field">
        <label>New password</label>
        <input id="new-password" type="password" minlength="10" autocomplete="new-password" required>
      </div>
      <div class="field">
        <label>Confirm new password</label>
        <input id="confirm-password" type="password" minlength="10" autocomplete="new-password" required>
      </div>
      <p class="muted">Use at least 10 characters. Your new password must be different from the temporary password.</p>
      <button class="primary-btn full">Create password & continue</button>
      <button class="ghost-btn full" id="back-login" type="button" style="margin-top:8px">Back to sign in</button>
    </form>`;

  const forgotView=info.sent
    ?`
      <h2>Check your email</h2>
      <p class="login-notice">If that email has an active Futxperform account, a reset link has been sent. The link expires in 15 minutes.</p>
      <button class="ghost-btn full" id="back-login" type="button">Back to sign in</button>`
    :`
      <h2>Reset password</h2>
      <p class="muted">Enter your Futxperform Email Access address. We will send a secure reset link if the account is active.</p>
      <form id="forgot-password-form">
        <div class="field">
          <label>Email address</label>
          <input id="forgot-email" type="email" autocomplete="username" required>
        </div>
        <button class="primary-btn full">Send reset link</button>
        <button class="ghost-btn full" id="back-login" type="button" style="margin-top:8px">Back to sign in</button>
      </form>`;

  const resetView=`
    <h2>Choose a new password</h2>
    <p class="muted">Create a new password for your Futxperform Affiliate account.</p>
    <form id="reset-password-form">
      <div class="field">
        <label>New password</label>
        <input id="reset-new-password" type="password" minlength="10" autocomplete="new-password" required>
      </div>
      <div class="field">
        <label>Confirm new password</label>
        <input id="reset-confirm-password" type="password" minlength="10" autocomplete="new-password" required>
      </div>
      <p class="muted">Use at least 10 characters. Saving it in your browser or password manager can make future sign-ins easier.</p>
      <button class="primary-btn full">Save new password</button>
      <button class="ghost-btn full" id="back-login" type="button" style="margin-top:8px">Back to sign in</button>
    </form>`;

  const view=
    step==='set-password'
      ?passwordView
      :step==='forgot-password'
        ?forgotView
        :step==='reset-password'
          ?resetView
          :loginView;

  app.innerHTML=`<div class="login-shell"><section class="login-visual"><div><div class="brand-mark large"><img src="${BRAND_LOGO_URL}" alt="FUTXPERFORM"></div><p class="brand-slogan">Built by Players. For Players.</p><h1>Affiliate operations, in one place.</h1><p>Meetings, signed-player follow-up, staff execution, reporting, files, payments and project work — inside one role-based workspace.</p><div class="login-points"><div class="login-point"><strong>Player operations</strong><br><small>Jaden Calendar, reminders and signed-player records.</small></div><div class="login-point"><strong>Staff accountability</strong><br><small>Shift plans, EOD reports, projects and attendance.</small></div><div class="login-point"><strong>Jaden clarity</strong><br><small>See what is active, blocked, completed and due next.</small></div><div class="login-point"><strong>Admin control</strong><br><small>History, access, maintenance and retention.</small></div></div></div><small>Secure password access • Role-based permissions</small></section><section class="login-form-wrap"><div class="login-card"><div class="brand-mark"><img src="${BRAND_LOGO_URL}" alt="FUTXPERFORM"></div><p class="eyebrow">FUTXPERFORM • Affiliate</p>${view}<p id="login-error" class="error-text"></p></div></section></div>`;

  if(step==='set-password'){
    document.querySelector('#back-login').onclick=()=>renderLogin();

    document.querySelector('#set-password-form').onsubmit=async e=>{
      e.preventDefault();

      const newPassword=val('new-password');
      const confirmPassword=val('confirm-password');
      const errorEl=document.querySelector('#login-error');

      errorEl.textContent='';

      if(newPassword.length<10){
        errorEl.textContent='Your new password must be at least 10 characters.';
        return;
      }

      if(newPassword!==confirmPassword){
        errorEl.textContent='The passwords do not match.';
        return;
      }

      try{
        await api('/api/auth/set-password',{
          method:'POST',
          body:{
            email:info.email,
            temporaryPassword:info.temporaryPassword,
            newPassword
          }
        });

        state.bootstrap=await api('/api/bootstrap');
        state.tab=ROLE_TABS[state.bootstrap.user.role][0];
        state.viewAs=null;

        renderShell();

      }catch(err){
        errorEl.textContent=err.message;
      }
    };

    return;
  }

  if(step==='forgot-password'){
    document.querySelector('#back-login').onclick=()=>renderLogin();

    if(info.sent) return;

    document.querySelector('#forgot-password-form').onsubmit=async e=>{
      e.preventDefault();
      const email=val('forgot-email').trim();
      const errorEl=document.querySelector('#login-error');
      errorEl.textContent='';

      try{
        await api('/api/auth/forgot-password',{
          method:'POST',
          body:{email}
        });

        renderLogin('forgot-password',{sent:true});
      }catch(err){
        errorEl.textContent=err.message;
      }
    };

    return;
  }

  if(step==='reset-password'){
    document.querySelector('#back-login').onclick=()=>{
      clearPasswordResetUrl();
      renderLogin();
    };

    document.querySelector('#reset-password-form').onsubmit=async e=>{
      e.preventDefault();

      const newPassword=val('reset-new-password');
      const confirmPassword=val('reset-confirm-password');
      const errorEl=document.querySelector('#login-error');
      errorEl.textContent='';

      if(newPassword.length<10){
        errorEl.textContent='Your new password must be at least 10 characters.';
        return;
      }

      if(newPassword!==confirmPassword){
        errorEl.textContent='The passwords do not match.';
        return;
      }

      try{
        await api('/api/auth/reset-password',{
          method:'POST',
          body:{
            token:info.token,
            newPassword
          }
        });

        clearPasswordResetUrl();
        renderLogin('login',{resetSuccess:true});
      }catch(err){
        errorEl.textContent=err.message;
      }
    };

    return;
  }

  document.querySelector('#forgot-password').onclick=()=>
    renderLogin('forgot-password');

  document.querySelector('#login-form').onsubmit=async e=>{
    e.preventDefault();

    const email=val('login-email').trim();
    const password=val('login-password');
    const errorEl=document.querySelector('#login-error');

    errorEl.textContent='';

    try{
      const result=await api('/api/auth/login',{
        method:'POST',
        body:{
          email,
          password
        }
      });

      if(result.requiresPasswordChange){
        renderLogin('set-password',{
          email,
          temporaryPassword:password,
          displayName:result.displayName,
          role:result.role
        });

        return;
      }

      state.bootstrap=await api('/api/bootstrap');
      state.tab=ROLE_TABS[state.bootstrap.user.role][0];
      state.viewAs=null;

      renderShell();

    }catch(err){
      errorEl.textContent=err.message;
    }
  };
}
function effectiveRole(){return state.viewAs||state.bootstrap.user.role;}function tabsForRole(){return ROLE_TABS[effectiveRole()]||state.bootstrap.tabs;}
function renderSidebarNav(tabs){

  let reportAdded=false;
  let sharedAdded=false;
  let affiliateAdminAdded=false;

  return tabs.map(t=>{

    /* =========================================
       REPORT
       ========================================= */

    if(
      t==='attendance' ||
      t==='eod' ||
      t==='weekly-report'
    ){

      if(reportAdded){
        return '';
      }

      reportAdded=true;

      const active=[
        'attendance',
        'eod',
        'weekly-report'
      ].includes(state.tab);

      return `
        <details
          class="fxp-report-nav"
          ${active?'open':''}
        >

          <summary class="${active?'active':''}">
            <span>Report</span>
            <span class="fxp-report-arrow">›</span>
          </summary>

          <div class="fxp-report-submenu">

            ${
              tabs.includes('attendance')
                ?`
                  <button
                    type="button"
                    data-tab="attendance"
                    class="${state.tab==='attendance'?'active':''}"
                  >
                    Attendance
                  </button>
                `
                :''
            }

            ${
              tabs.includes('eod')
                ?`
                  <button
                    type="button"
                    data-tab="eod"
                    class="${state.tab==='eod'?'active':''}"
                  >
                    Daily Report
                  </button>
                `
                :''
            }

            ${
              tabs.includes('weekly-report')
                ?`
                  <button
                    type="button"
                    data-tab="weekly-report"
                    class="${state.tab==='weekly-report'?'active':''}"
                  >
                    Weekly Report
                  </button>
                `
                :''
            }

          </div>

        </details>
      `;
    }


    /* =========================================
       SHARED
       ========================================= */

    if(
      t==='files' ||
      t==='vault'
    ){

      if(sharedAdded){
        return '';
      }

      sharedAdded=true;

      const active=[
        'files',
        'vault'
      ].includes(state.tab);

      return `
        <details
          class="fxp-report-nav"
          ${active?'open':''}
        >

          <summary class="${active?'active':''}">
            <span>Shared</span>
            <span class="fxp-report-arrow">›</span>
          </summary>

          <div class="fxp-report-submenu">

            ${
              tabs.includes('files')
                ?`
                  <button
                    type="button"
                    data-tab="files"
                    class="${state.tab==='files'?'active':''}"
                  >
                    Files
                  </button>
                `
                :''
            }

            ${
              tabs.includes('vault')
                ?`
                  <button
                    type="button"
                    data-tab="vault"
                    class="${state.tab==='vault'?'active':''}"
                  >
                    Passwords
                  </button>
                `
                :''
            }

          </div>

        </details>
      `;
    }


    /* =========================================
       AFFILIATE ADMIN
       ========================================= */

    if(
      t==='access' ||
      t==='audit' ||
      t==='maintenance'
    ){

      if(affiliateAdminAdded){
        return '';
      }

      affiliateAdminAdded=true;

      const active=[
        'access',
        'audit',
        'maintenance'
      ].includes(state.tab);

      return `
        <details
          class="fxp-report-nav"
          ${active?'open':''}
        >

          <summary class="${active?'active':''}">
            <span>${effectiveRole()==='client'?'Workspace Access':'Affiliate Admin'}</span>
            <span class="fxp-report-arrow">›</span>
          </summary>

          <div class="fxp-report-submenu">

            ${
              tabs.includes('access')
                ?`
                  <button
                    type="button"
                    data-tab="access"
                    class="${state.tab==='access'?'active':''}"
                  >
                    Access
                  </button>
                `
                :''
            }

            ${
              tabs.includes('audit')
                ?`
                  <button
                    type="button"
                    data-tab="audit"
                    class="${state.tab==='audit'?'active':''}"
                  >
                    Task & Audit History
                  </button>
                `
                :''
            }

            ${
              tabs.includes('maintenance')
                ?`
                  <button
                    type="button"
                    data-tab="maintenance"
                    class="${state.tab==='maintenance'?'active':''}"
                  >
                    Maintenance
                  </button>
                `
                :''
            }

          </div>

        </details>
      `;
    }


    /* =========================================
       NORMAL SIDEBAR ITEMS
       ========================================= */

    return `
      <button
        type="button"
        data-tab="${t}"
        class="${state.tab===t?'active':''}"
      >
        <span>${LABELS[t]}</span>
      </button>
    `;

  }).join('');
}
function affiliateAttendanceLabel(user){
  const status=String(user?.presenceStatus||'offline').toLowerCase();
  if(status==='break')return'BREAK';
  return status==='offline'?'OUT':'IN';
}
function canReturnToHub(user){
  const email=String(user?.email||'').trim().toLowerCase();
  return user?.role==='admin'||(user?.role==='client'&&email==='futxperform@gmail.com');
}
function renderShell(){
  ensureProfessionalUiStyles();
  const user=state.bootstrap.user,tabs=tabsForRole();if(!tabs.includes(state.tab))state.tab=tabs[0];
  app.innerHTML=`<div class="app-shell"><aside class="sidebar"><div class="sidebar-brand"><div class="brand-mark"><img src="${BRAND_LOGO_URL}"></div><div><strong>FUTXPERFORM</strong><span>Affiliate Operations</span></div></div><nav class="nav">${renderSidebarNav(tabs)}</nav><div class="sidebar-footer"><div class="user-mini"><strong>${esc(user.displayName)}</strong><br>${esc(user.email)}<br><span class="badge gray" style="margin-top:7px">${esc(roleLabel(user.role))}</span></div>${canReturnToHub(user)?'<a href="https://futxperform-hub.futxperform.workers.dev/" class="fxp-hub-back full">Back to Hub</a>':''}<button id="logout" class="ghost-btn full" style="margin-top:8px">Sign out</button></div></aside><main class="main"><header class="topbar"><div class="topbar-left"><h1>${LABELS[state.tab]}</h1><p>${roleSubtitle(effectiveRole())}</p></div><div class="topbar-actions"><span class="global-profile-avatar" title="${esc(user.displayName)}">${user.hasAvatar?`<img src="/api/chat-profile-avatar" alt="${esc(user.displayName)} profile picture">`:esc(String(user.displayName||'?').trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase())}</span>${user.role==='admin'?`<select id="view-as" class="status-select"><option value="">Admin view</option><option value="client" ${state.viewAs==='client'?'selected':''}>View as Jaden</option><option value="staff" ${state.viewAs==='staff'?'selected':''}>View as Staff</option><option value="trainee" ${state.viewAs==='trainee'?'selected':''}>View as Trainee</option></select>`:''}</div></header><section class="content" id="content"><div class="card">Loading</div></section></main></div>`;
  document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{state.tab=b.dataset.tab;if(state.tab==='projects'||state.projectId){state.projectId=null;history.replaceState({},'',location.pathname);}renderShell();});document.querySelector('#logout').onclick=async()=>{await api('/api/auth/logout',{method:'POST'}).catch(()=>{});state.bootstrap=null;renderLogin();};document.querySelector('#back-to-hub')?.addEventListener('click',()=>{
  window.location.href='https://futxperform-hub.futxperform.workers.dev/';
});document.querySelector('#view-as')?.addEventListener('change',e=>{state.viewAs=e.target.value||null;state.tab=ROLE_TABS[state.viewAs||'admin'][0];renderShell();});bindFxpTopbarUtilities();loadCurrentTab();renderMessengerChat();
}
function ensureFxpThemeStyles(){
  if(document.querySelector('#fxp-theme-styles'))return;

  document.head.insertAdjacentHTML('beforeend',`
    <style id="fxp-theme-styles">

      /* =========================================
         TOPBAR UTILITY BUTTONS
         ========================================= */

      .fxp-topbar-utility{
        min-height:34px;
        padding:7px 11px;

        display:inline-flex;
        align-items:center;
        justify-content:center;
        gap:7px;

        border:1px solid #2a3337;
        border-radius:9px;

        background:#0c1113;
        color:#e7ecee;

        font-size:11px;
        font-weight:550;

        cursor:pointer;

        transition:
          border-color .15s ease,
          background .15s ease;
      }

      .fxp-topbar-utility:hover{
        border-color:#d4a62a;
        background:#12181a;
      }

      .fxp-messages-top{
        padding-left:10px;
        padding-right:12px;
      }

      .fxp-message-icon{
        width:18px;
        height:18px;

        display:inline-flex;
        align-items:center;
        justify-content:center;

        border-radius:6px;

        background:#d4a62a;
        color:#050505;

        font-size:10px;
        font-weight:700;

        line-height:1;
      }


      /* =========================================
         SMALLER MESSENGER
         ========================================= */

      .fxp-chat-panel{
        width:310px !important;
        height:430px !important;

        right:20px !important;
        bottom:20px !important;

        border-radius:13px !important;
      }

      .fxp-chat-head{
        min-height:54px !important;

        padding:
          0 10px
          0 12px !important;
      }

      .fxp-chat-head strong{
        font-size:13px !important;
      }

      .fxp-chat-head small{
        font-size:10px !important;
      }

      .fxp-chat-icon-btn{
        width:29px !important;
        height:29px !important;

        border-radius:7px !important;

        font-size:13px !important;
      }

      .fxp-chat-user{
        padding:9px 12px !important;
        gap:9px !important;
      }

      .fxp-chat-avatar{
        width:32px !important;
        height:32px !important;

        font-size:12px !important;
      }

      .fxp-chat-user-info strong{
        font-size:12px !important;
      }

      .fxp-chat-user-info small{
        margin-top:1px !important;
        font-size:10px !important;
      }

      .fxp-chat-status{
        width:7px !important;
        height:7px !important;
      }

      .fxp-chat-messages{
        padding:10px !important;
        gap:7px !important;
      }

      .fxp-chat-bubble{
        max-width:80% !important;

        padding:7px 9px !important;

        border-radius:11px !important;

        font-size:11px !important;
        line-height:1.4 !important;
      }

      .fxp-chat-bubble small{
        margin-top:4px !important;

        font-size:8px !important;
      }

      .fxp-chat-compose{
        padding:8px !important;
        gap:6px !important;
      }

      .fxp-chat-compose input{
        height:34px !important;

        padding:0 9px !important;

        font-size:11px !important;

        border-radius:8px !important;
      }

      .fxp-chat-send{
        height:34px !important;

        padding:0 11px !important;

        font-size:10px !important;

        border-radius:8px !important;
      }

      .fxp-chat-loading,
      .fxp-chat-empty{
        padding:15px !important;

        font-size:11px !important;
      }

      .fxp-chat-launcher{
        width:48px !important;
        height:48px !important;

        right:20px !important;
        bottom:20px !important;
      }

      .fxp-chat-launcher svg{
        width:21px !important;
        height:21px !important;
      }


      @media(max-width:600px){

        .fxp-chat-panel{
          width:
            calc(100vw - 24px) !important;

          height:
            min(62vh,460px) !important;

          right:12px !important;
          bottom:12px !important;
        }

      }

    </style>`
  );
}


async function openMessengerInbox(){

  if(
    !document.querySelector(
      '#fxp-chat-panel'
    )
  ){

    await renderMessengerChat();

  }


  messengerState.open=true;

  messengerState.userId=null;

  messengerState.userName='';
  messengerState.userOnline=false;


  const launcher=
    document.querySelector(
      '#fxp-chat-launcher'
    );


  const panel=
    document.querySelector(
      '#fxp-chat-panel'
    );


  if(launcher){
    launcher.hidden=true;
  }


  if(panel){
    panel.hidden=false;
  }


  await showMessengerUsers();

}


function bindFxpTopbarUtilities(){

  ensureFxpThemeStyles();


  


  


  

}

function ensureProfessionalUiStyles(){
  if(document.querySelector('#fxp-professional-ui'))return;

  document.head.insertAdjacentHTML('beforeend',`
    <style id="fxp-professional-ui">

      /* ========================================
         MAIN WORKSPACE
         Sidebar intentionally left untouched
         ======================================== */

      .main{
        font-size:13px;
      }

      .topbar{
        min-height:64px;
        padding:10px 22px;
        border-bottom:1px solid #1d2529;
        background:#050707;
      }

      .topbar-left h1{
        margin:0;
        font-size:18px;
        line-height:1.15;
        font-weight:650;
        letter-spacing:.01em;
      }

      .topbar-left p{
        margin:4px 0 0;
        font-size:12px;
        line-height:1.35;
        color:#7f8a90;
      }

      .topbar-actions{
        display:flex;
        align-items:center;
        gap:8px;
      }

      .topbar-actions .status-select{
        min-height:36px;
        padding:0 34px 0 12px;
        font-size:12px;
        border-radius:9px;
      }

      .content{
        padding:20px 24px 36px;
      }

      /* ========================================
         PAGE HEADINGS
         ======================================== */

      .content .page-head{
        margin-bottom:14px;
        gap:14px;
        align-items:flex-start;
      }

      .content .page-head.compact{
        align-items:center;
      }

      .content .page-head h2{
        margin:0;
        font-size:20px;
        line-height:1.2;
        font-weight:650;
        letter-spacing:-.015em;
      }

      .content .page-head h3{
        margin:0;
      }

      .content .page-head p{
        margin:5px 0 0;
        max-width:760px;
        font-size:13px;
        line-height:1.5;
        color:#8e989d;
      }

      .content .eyebrow{
        margin-bottom:6px;
        font-size:10px;
        line-height:1.2;
        letter-spacing:.09em;
        text-transform:uppercase;
      }

      /* ========================================
         CARDS
         ======================================== */

      .content .card{
        padding:14px 16px;
        border-radius:10px;
        border-color:#222b2f;
      }

      .content .card h2{
        font-size:18px;
      }

      .content .card h3{
        margin-top:0;
        margin-bottom:8px;
        font-size:13px;
        line-height:1.3;
        font-weight:650;
        letter-spacing:.01em;
      }

      .content .card p{
        font-size:13px;
        line-height:1.5;
      }

      .content .grid{
        gap:12px;
      }

      /* ========================================
         METRIC CARDS
         ======================================== */

      .content .metric{
        min-height:92px;
        padding:14px 16px;
      }

      .content .metric .label{
        font-size:10px;
        line-height:1.3;
        letter-spacing:.06em;
        text-transform:uppercase;
        color:#818c91;
      }

      .content .metric .number{
        margin-top:8px;
        font-size:27px;
        line-height:1;
        font-weight:650;
        letter-spacing:-.025em;
      }

      /* ========================================
         BUTTONS
         Main workspace only
         ======================================== */

      .main .primary-btn,
      .main .secondary-btn,
      .main .ghost-btn,
      .main .danger-btn{
        min-height:34px;
        padding:7px 11px;
        border-radius:8px;
        font-size:12px;
        line-height:1.2;
      }

      .main .primary-btn.inline,
      .main .secondary-btn.inline,
      .main .ghost-btn.inline{
        min-height:auto;
        padding:6px 9px;
      }

      .main .actions{
        gap:6px;
      }

      /* ========================================
         TABLES - ALL TABS
         ======================================== */

      .content .table-wrap{
        border-radius:10px;
        border-color:#222b2f;
      }

      .content table{
        font-size:12px;
      }

      .content th{
        padding:10px 12px;
        font-size:10px;
        line-height:1.25;
        letter-spacing:.055em;
        text-transform:uppercase;
        color:#899399;
        font-weight:650;
      }

      .content td{
        padding:10px 12px;
        line-height:1.4;
        vertical-align:middle;
      }

      .content td strong{
        font-size:12px;
        font-weight:600;
      }

      .content td small{
        font-size:11px;
        line-height:1.4;
      }

      .content tr{
        border-color:#1d2529;
      }

      /* ========================================
         BADGES + STATUS
         ======================================== */

      .content .badge{
        padding:4px 7px;
        font-size:9px;
        line-height:1.1;
        border-radius:999px;
        letter-spacing:.025em;
      }

      .content .presence-chip{
        padding:4px 8px;
        font-size:10px;
      }

      .content .timestamp{
        font-size:10px;
        color:#727e84;
      }

      .content .muted{
        font-size:12px;
        line-height:1.45;
      }

      /* ========================================
         FORMS
         ======================================== */

      .content input,
      .content select,
      .content textarea{
        font-size:12px;
        border-radius:8px;
      }

      .content input,
      .content select{
        min-height:36px;
      }

      .content textarea{
        line-height:1.5;
      }

      .content .field label{
        margin-bottom:5px;
        font-size:11px;
        font-weight:600;
      }

      .content .toolbar{
        gap:8px;
      }

      .content .toolbar input{
        min-height:36px;
      }

      /* ========================================
         LISTS
         ======================================== */

      .content .list-item{
        padding:10px 0;
      }

      .content .list-item strong{
        font-size:12px;
      }

      .content .list-item small{
        margin-top:3px;
        font-size:11px;
        line-height:1.4;
      }

      /* ========================================
         DASHBOARD
         ======================================== */

      .fxp-dashboard-intro{
        display:flex;
        justify-content:space-between;
        align-items:flex-start;
        gap:20px;
        margin-bottom:15px;
      }

      .fxp-dashboard-intro h2{
        margin:0;
        font-size:20px;
        line-height:1.2;
        font-weight:650;
        letter-spacing:-.015em;
      }

      .fxp-dashboard-intro p{
        margin:5px 0 0;
        font-size:13px;
        color:#8e989d;
      }

      .fxp-dashboard-metrics{
        margin-bottom:12px;
      }

      .fxp-dashboard-attendance{
        margin-bottom:12px;
        padding:11px 14px !important;
        display:flex;
        align-items:center;
        justify-content:space-between;
        gap:16px;
      }

      .fxp-dashboard-attendance h3{
        margin:0 0 3px !important;
        font-size:12px !important;
      }

      .fxp-dashboard-attendance p{
        margin:0;
        font-size:12px !important;
        color:#849096;
      }

      .fxp-dashboard-two{
        margin-top:0 !important;
        margin-bottom:12px;
      }

      .fxp-dashboard-two .card{
        min-height:150px;
      }

      .fxp-dashboard-shift{
        margin-top:0 !important;
      }

      .fxp-dashboard-shift .page-head{
        margin-bottom:10px;
      }

      .shift-row{
        min-height:44px;
        padding:7px 0;
      }

      .shift-row strong{
        font-size:12px;
      }

      /* ========================================
         PROJECTS
         ======================================== */

      .content .project-card{
        padding:15px;
        min-height:auto;
      }

      .content .project-card h3{
        font-size:13px;
      }

      .content .project-card p{
        font-size:12px;
      }

      .content .project-hero{
        padding:18px;
      }

      .content .project-hero h2{
        font-size:21px;
      }

      .content .project-section{
        padding:16px;
      }

      .content .project-section h3{
        font-size:13px;
      }

      /* ========================================
         CALENDAR
         ======================================== */

      .content .calendar-head{
        margin-bottom:10px;
      }

      .content .calendar-date{
        font-size:11px;
      }

      .content .calendar-event{
        font-size:10px;
        line-height:1.35;
      }

      .content .calendar-event small{
        font-size:9px;
      }

      /* ========================================
         NOTES
         ======================================== */

      .content .personal-notes-card{
        padding:14px;
      }

      .content .personal-notes-area{
        font-size:13px;
        line-height:1.6;
      }

      /* ========================================
         EOD / WEEKLY
         ======================================== */

      .content .eod-card{
        padding:14px;
      }

      .content .eod-times strong{
        font-size:14px;
      }

      .content .activity-summary{
        font-size:10px;
      }

      /* ========================================
         MODALS
         ======================================== */

      .modal{
        border-radius:12px;
      }

      .modal-head{
        padding:14px 16px;
      }

      .modal-head h3{
        font-size:15px;
      }

      .modal .field label{
        font-size:11px;
      }

      .modal input,
      .modal select,
      .modal textarea{
        font-size:12px;
        border-radius:8px;
      }

      .modal .primary-btn,
      .modal .secondary-btn,
      .modal .ghost-btn,
      .modal .danger-btn{
        min-height:35px;
        padding:8px 11px;
        font-size:12px;
        border-radius:8px;
      }

      /* ========================================
         SMALL LAPTOP / TABLET
         ======================================== */

      @media(max-width:1100px){

        .content{
          padding:18px;
        }

        .content .grid.cols-4{
          grid-template-columns:repeat(2,minmax(0,1fr));
        }

      }

      @media(max-width:700px){

        .content{
          padding:14px;
        }

        .fxp-dashboard-intro,
        .fxp-dashboard-attendance{
          flex-direction:column;
        }

        .content .grid.cols-4,
        .content .grid.cols-3,
        .content .grid.cols-2{
          grid-template-columns:1fr;
        }

      }

    </style>`
  );
}

function roleSubtitle(role){return({client:'Jadens player operations, reminders and shared staff work',admin:'System-wide status, access and operational controls',staff:'Your shift, shared tasks, projects and player activity',trainee:'Your dashboard, tasks, projects, files, attendance and reporting'})[role]||'';}
async function loadCurrentTab(){const c=document.querySelector('#content');c.innerHTML='<div class="card">Loading</div>';try{const r=effectiveRole(),map={dashboard:()=>renderDashboard(r),calendar:renderCalendar,'sixth-week':renderSixthWeek,payments:renderPayments,tasks:()=>renderTasks(r),'player-activity':renderPlayerActivity,files:renderFiles,projects:()=>state.projectId?renderProjectPage(state.projectId):renderProjects(),attendance:renderAttendance,'weekly-report':renderWeeklyReport,eod:renderEod,vault:renderVault,access:renderAccess,audit:renderAudit,maintenance:renderMaintenance,notes:renderNotes,meetings:renderMeetings};await (map[state.tab]||map.dashboard)();}catch(err){c.innerHTML=`<div class="card error-card"><p class="eyebrow">Something needs attention</p><h3>We couldnt load this section</h3><p class="error-text">${esc(err.message)}</p><button class="secondary-btn" id="retry">Try again</button></div>`;document.querySelector('#retry').onclick=loadCurrentTab;}}

async function renderDashboard(role){

  const d=await api('/api/dashboard');
  const c=document.querySelector('#content');

  const open=d.tasks.filter(
    t=>!['done','cancelled'].includes(t.status)
  );

  const workRole=
    ['admin','staff','trainee'].includes(role);

  const firstName=
    state.bootstrap.user.displayName.split(' ')[0];

  const openDue=
    open.filter(x=>x.due_at).length;

  const availableStaff=
    (d.staff||[]).filter(
      x=>
        (x.availability_status||
         x.presence_status)==='available'
    ).length;


  c.innerHTML=`

    <div class="fxp-dashboard-intro">

      <div>

        <h2>
          ${greeting()}, ${esc(firstName)}
        </h2>

        <p>
          ${
            role==='client'
              ?'Your player operations and priorities at a glance.'
              :'Your workspace overview and priorities for today.'
          }
        </p>

      </div>


      ${
        role==='client'
          ?'<button class="primary-btn" id="quick-task">+ Post a task</button>'
          :''
      }

    </div>


    <div class="grid cols-4 fxp-dashboard-metrics">

      <div class="card metric">

        <div class="label">
          Upcoming meetings
        </div>

        <div class="number">
          ${d.meetings.length}
        </div>

      </div>


      <div class="card metric">

        <div class="label">
          Open tasks
        </div>

        <div class="number">
          ${open.length}
        </div>

      </div>


      <div class="card metric">

        <div class="label">
          Waiting on Jaden
        </div>

        <div class="number">
          ${
            open.filter(
              x=>
                x.status==='waiting_client'||
                x.needs_client_action
            ).length
          }
        </div>

      </div>


      <div class="card metric">

        <div class="label">

          ${
            role==='client'
              ?'Tasks with due dates'
              :'Available staff'
          }

        </div>

        <div class="number">

          ${
            role==='client'
              ?openDue
              :availableStaff
          }

        </div>

      </div>

    </div>


    ${
      workRole
        ?`

          <div class="card fxp-dashboard-attendance">

            <div>

              <h3>
                Shift attendance
              </h3>

              <p>
                Clock your shift without leaving the dashboard.
              </p>

            </div>


            <div class="actions">

              <button
                class="primary-btn dashboard-att"
                data-action="clock-in"
              >
                I'm In
              </button>

              <button
                class="secondary-btn dashboard-att"
                data-action="break-start"
              >
                Break
              </button>

              <button
                class="secondary-btn dashboard-att"
                data-action="break-end"
              >
                Back
              </button>

              <button
                class="danger-btn dashboard-att"
                data-action="clock-out"
              >
                I'm Out
              </button>

            </div>

          </div>

        `
        :''
    }


    <div class="grid cols-2 fxp-dashboard-two">

      <div class="card">

        <h3>
          Needs attention
        </h3>

        <div class="list">

          ${
            open.slice(0,6)
              .map(taskItemCompact)
              .join('')||

            '<p class="muted">No open tasks.</p>'
          }

        </div>

      </div>


      <div class="card">

        <h3>
          Upcoming meetings
        </h3>

        <div class="list">

          ${
            d.meetings.slice(0,5)
              .map(meetingItem)
              .join('')||

            '<p class="muted">No upcoming meetings.</p>'
          }

        </div>

      </div>

    </div>


    ${
      workRole
        ?`

          <div class="card fxp-dashboard-shift">

            <div class="page-head compact">

              <div>

                <h3>
                  My shift tasks
                </h3>

                <p>
                  Incomplete items carry over to your next shift.
                </p>

              </div>


              <button
                class="primary-btn"
                id="add-shift"
              >
                + Add
              </button>

            </div>


            <div class="shift-list">

              ${
                d.shiftPlan
                  .map(shiftItem)
                  .join('')||

                '<p class="muted">No shift tasks listed yet.</p>'
              }

            </div>

          </div>

        `
        :''
    }

  `;


  document.querySelector(
    '#quick-task'
  )?.addEventListener(
    'click',
    openTaskModal
  );


  document.querySelector(
    '#add-shift'
  )?.addEventListener(
    'click',
    openShiftModal
  );


  document.querySelectorAll(
    '.dashboard-att'
  ).forEach(b=>{

    b.onclick=async()=>{

      const action=
        b.dataset.action;


      if(action==='clock-out'){

        openClockOutModal();

        return;
      }


      await api(
        `/api/attendance/${action}`,
        {
          method:'POST',
          body:{}
        }
      );


      toast(
        action==='clock-in'
          ?'You are clocked in'
          :action==='break-start'
            ?'Break started'
            :'Welcome back'
      );


      state.bootstrap=
        await api('/api/bootstrap');


      renderShell();

    };

  });


  bindShiftActions();

}
function shiftItem(i){return `<div class="shift-row ${i.completed?'done':''}"><button class="shift-check" data-id="${i.id}" data-completed="${i.completed?1:0}">${i.completed?'':'—‹'}</button><div><strong>${esc(i.title)}</strong>${i.carryover_from_id?'<small>Carried over from the prior shift</small>':''}</div><button class="danger-link shift-delete" data-id="${i.id}">Remove</button></div>`;}
function bindShiftActions(){document.querySelectorAll('.shift-check').forEach(b=>b.onclick=async()=>{await api(`/api/shift-plan/${b.dataset.id}`,{method:'PATCH',body:{completed:b.dataset.completed!=='1'}});loadCurrentTab();});document.querySelectorAll('.shift-delete').forEach(b=>b.onclick=async()=>{await api(`/api/shift-plan/${b.dataset.id}`,{method:'DELETE'});loadCurrentTab();});}
function openShiftModal(){modal('Add shift task',`<form id="shift-form"><div class="field"><label>What do you need to finish this shift?</label><input id="shift-title" required placeholder="e.g. Follow up player documents"></div><button class="primary-btn full">Add to shift</button></form>`);document.querySelector('#shift-form').onsubmit=async e=>{e.preventDefault();await api('/api/shift-plan',{method:'POST',body:{title:val('shift-title')}});closeModal();loadCurrentTab();};}

async function renderCalendar(){
  const [data,history,players]=await Promise.all([api('/api/meetings'),api('/api/meetings?archived=1'),api('/api/players')]),c=document.querySelector('#content'),d=state.calendarDate,y=d.getFullYear(),m=d.getMonth();
  const dueCalls=(players.players||[]).filter(p=>p.program_start_date).map(p=>({date:addDays(p.program_start_date,42),name:`${p.first_name} ${p.last_name}`}));
  c.innerHTML=`<div class="page-head"><div><h2>Jaden Calendar</h2><p>Every scheduled 6th-week call and manual meeting appears here. Calls are 60 minutes and retain the timezone chosen at scheduling.</p></div><button class="primary-btn" id="new-meeting">+ Schedule player meeting</button></div><div class="card"><div class="calendar-head"><button class="ghost-btn" id="prev" title="Previous month" aria-label="Previous month">&larr;</button><strong>${d.toLocaleDateString([],{month:'long',year:'numeric'})}</strong><button class="ghost-btn" id="next" title="Next month" aria-label="Next month">&rarr;</button></div>${calendarHtml(y,m,data.meetings,dueCalls)}</div><div class="card" style="margin-top:16px"><h3>Recent meeting archive</h3><p class="muted">Completed/cancelled/no-show meetings stay retrievable for 7 days.</p><div class="list">${(history.meetings||[]).slice(-12).reverse().map(meetingItem).join('')||'<p class="muted">No recent archive.</p>'}</div></div>`;
  document.querySelector('#prev').onclick=()=>{state.calendarDate=new Date(y,m-1,1);renderCalendar();};document.querySelector('#next').onclick=()=>{state.calendarDate=new Date(y,m+1,1);renderCalendar();};document.querySelector('#new-meeting').onclick=openMeetingModal;
}
function calendarHtml(y,m,meetings,dueCalls=[]){
  const first=new Date(y,m,1),start=new Date(y,m,1-first.getDay()),cells=[];
  for(let i=0;i<42;i++){const day=new Date(start);day.setDate(start.getDate()+i);const key=localKey(day),events=meetings.filter(x=>localKey(new Date(x.start_at))===key),due=dueCalls.filter(x=>x.date===key);cells.push(`<div class="calendar-cell ${day.getMonth()===m?'':'outside'}"><div class="calendar-date">${day.getDate()}</div>${due.map(x=>`<div class="calendar-event due-event">6th week due· ${esc(x.name)}<small>Clear Jadens schedule</small></div>`).join('')}${events.map(x=>`<div class="calendar-event" title="${esc(x.timezone||'')}">${timeShort(x.start_at)}· ${esc(x.first_name)} ${esc(x.last_name)}<small>${esc(x.meeting_type?.replaceAll('_',' ')||'Meeting')} ${esc(x.timezone||'')}</small></div>`).join('')}</div>`);}
  return `<div class="calendar-grid">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(x=>`<div class="calendar-dayname">${x}</div>`).join('')}${cells.join('')}</div>`;
}
async function openMeetingModal(){
  modal('Schedule Google Meet',`<form id="meeting-form"><div class="field autocomplete-wrap"><label>Player</label><input id="m-player-name" autocomplete="off" placeholder="Start typing a GHL player name" required><input id="m-player-id" type="hidden"><div id="player-suggest" class="suggestions"></div></div><div class="grid cols-2"><div class="field"><label>Player email</label><input id="m-player-email" type="email" required placeholder="player@email.com"></div><div class="field"><label>Jaden Gasking</label><input id="m-client-email" type="email" value="futxperform@gmail.com" readonly></div></div><div class="field"><label>Meeting type</label><select id="m-type"><option value="standard">Standard player call</option><option value="sixth_week">6th-week call</option><option value="follow_up">Follow-up</option></select></div><div class="grid cols-2"><div class="field"><label>Start date & time</label><input id="m-start" type="datetime-local" required></div><div class="field"><label>Timezone</label><select id="m-timezone">${timezoneOptions()}</select></div></div><p class="muted">Duration is automatically 60 minutes. Select the timezone that the scheduled time belongs to. The invite is sent to the player and Jadens <strong>futxperform@gmail.com</strong> account.</p><button class="primary-btn full">Create Google Meet</button></form>`);
  let timer;document.querySelector('#m-player-name').oninput=e=>{clearTimeout(timer);timer=setTimeout(async()=>{const q=e.target.value.trim(),box=document.querySelector('#player-suggest');if(q.length<1){box.innerHTML='';return;}const r=await api(`/api/players/search?q=${encodeURIComponent(q)}`);box.innerHTML=r.players.map(p=>`<button type="button" class="suggestion" data-id="${p.id}" data-name="${escAttr(`${p.first_name} ${p.last_name}`)}" data-email="${escAttr(p.email||'')}"><strong>${esc(p.first_name)} ${esc(p.last_name)}</strong><small>${esc(p.email||'No email')} ${p.country?` ${esc(p.country)}`:''}</small></button>`).join('')||'<div class="suggestion-empty">No matching GHL/local player.</div>';document.querySelectorAll('.suggestion').forEach(b=>b.onclick=()=>{document.querySelector('#m-player-id').value=b.dataset.id;document.querySelector('#m-player-name').value=b.dataset.name;document.querySelector('#m-player-email').value=b.dataset.email;box.innerHTML='';});},250);};
  document.querySelector('#meeting-form').onsubmit=async e=>{e.preventDefault();if(!val('m-player-id'))return toast('Select a player from the suggestions','error');const r=await api('/api/meetings',{method:'POST',body:{playerId:val('m-player-id'),playerEmail:val('m-player-email'),clientEmail:'futxperform@gmail.com',meetingType:val('m-type'),startLocal:val('m-start'),timezone:val('m-timezone')}});closeModal();modal('Meeting scheduled',`<p><strong>${dateTime(r.startAt)}</strong><br>${esc(r.timezone)}</p>${r.demo?'<div class="dev-code">Google is not connected yet, so this is a demo Meet URL.</div>':''}<a class="primary-btn inline" href="${escAttr(r.meetUrl||'#')}" target="_blank">Open Google Meet</a>`);};
}
function timezoneOptions(){const fallback=['Pacific/Honolulu','America/Los_Angeles','America/Denver','America/Chicago','America/New_York','America/Sao_Paulo','Europe/London','Europe/Paris','Europe/Berlin','Europe/Istanbul','Africa/Johannesburg','Asia/Dubai','Asia/Kolkata','Asia/Bangkok','Asia/Manila','Asia/Tokyo','Australia/Perth','Australia/Sydney','Pacific/Auckland'];const local=Intl.DateTimeFormat().resolvedOptions().timeZone||'Asia/Manila';const supported=typeof Intl.supportedValuesOf==='function'?Intl.supportedValuesOf('timeZone'):fallback;return [...new Set([local,...supported])].map(z=>`<option value="${z}" ${z===local?'selected':''}>${z.replaceAll('_',' ')}</option>`).join('');}

async function renderSixthWeek(){
  const [p,m,g,t]=await Promise.all([
    api('/api/players'),
    api('/api/meetings'),
    api('/api/google/status').catch(()=>({connected:false})),
    api('/api/email-templates').catch(()=>({templates:[]}))
  ]);

  const c=document.querySelector('#content');
  const tpl=t.templates.find(x=>x.template_key==='sixth_week');

  const today=localKey(new Date());

  const dayDifference=(from,to)=>{
    return Math.round(
      (
        Date.parse(`${to}T00:00:00Z`) -
        Date.parse(`${from}T00:00:00Z`)
      ) / 86400000
    );
  };

  const active=(p.players||[])
    .filter(x=>x.program_start_date && x.player_status==='active')
    .map(x=>{
      const due=addDays(x.program_start_date,42);
      const daysUntilDue=dayDifference(today,due);

      const meet=(m.meetings||[]).find(k=>
        k.player_id===x.id &&
        k.meeting_type==='sixth_week' &&
        ['scheduled','live'].includes(k.status)
      );

      return {
        ...x,
        sixthWeekDue:due,
        daysUntilDue,
        sixthWeekMeeting:meet||null
      };
    })
    .filter(x=>
      x.daysUntilDue>=0 &&
      x.daysUntilDue<=7
    )
    .sort((a,b)=>
      a.sixthWeekDue.localeCompare(b.sixthWeekDue)
    );

  const dueLabel=x=>{
    if(x.daysUntilDue===0){
      return `<span class="badge danger">Due today</span>`;
    }

    if(x.daysUntilDue===1){
      return `<span class="badge warn">Due tomorrow</span>`;
    }

    return `<span class="badge warn">In ${x.daysUntilDue} days</span>`;
  };

  const meetingLabel=x=>{
    const meet=x.sixthWeekMeeting;

    if(!meet){
      return `
        <span class="badge danger">Not booked</span>
        <br>
        <small>No 6th-week meeting scheduled yet</small>
      `;
    }

    return `
      <span class="badge good">Booked</span>
      <br>
      <strong>${dateTime(meet.start_at)}</strong>
      <br>
      <small>${esc(meet.timezone||'')}</small>
    `;
  };

  c.innerHTML=`
    <div class="page-head">
      <div>
        <h2>6th-week calls</h2>
        <p>
          Players appear here beginning 7 days before their 6th-week due date.
          The due date is calculated as the GHL Program Start Date + 42 days.
        </p>
      </div>

      <div class="actions">
        ${
          ['admin','client'].includes(effectiveRole())
            ? '<button class="secondary-btn" id="sync-ghl-players">Sync GHL Players</button>'
            : ''
        }

        ${
          g.connected
            ? '<span class="badge good">futxperform@gmail.com connected</span>'
            : '<button class="secondary-btn" id="connect-google">Connect to futxperform@gmail.com</button>'
        }

        ${
          tpl
            ? '<button class="ghost-btn" id="edit-week6-template">Edit reminder template</button>'
            : ''
        }
      </div>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Player</th>
            <th>Program start</th>
            <th>6th week due</th>
            <th>Due status</th>
            <th>Meeting</th>
            <th>Actions</th>
          </tr>
        </thead>

        <tbody>
          ${
            active.map(x=>`
              <tr>
                <td>
                  <strong>${esc(x.first_name)} ${esc(x.last_name)}</strong>
                  <br>
                  <small>${esc(x.email||'No email in GHL')}</small>
                </td>

                <td>
                  ${dateOnly(x.program_start_date)}
                </td>

                <td>
                  <strong>${dateOnly(x.sixthWeekDue)}</strong>
                </td>

                <td>
                  ${dueLabel(x)}
                </td>

                <td>
                  ${meetingLabel(x)}
                </td>

                <td>
                  <div class="actions">
                    <button
                      class="secondary-btn week6-link"
                      data-id="${x.id}">
                      Choose times & create link
                    </button>

                    ${
                      x.sixthWeekMeeting
                        ? ''
                        : `
                          <button
                            class="primary-btn week6-remind"
                            data-id="${x.id}">
                            Send reminder
                          </button>
                        `
                    }
                  </div>
                </td>
              </tr>
            `).join('')
            ||
            `
              <tr>
                <td colspan="6">
                  No players are due for a 6th-week call within the next 7 days.
                </td>
              </tr>
            `
          }
        </tbody>
      </table>
    </div>
  `;

  document.querySelector('#sync-ghl-players')
    ?.addEventListener(
      'click',
      async (event)=>{
        const button =
          event.currentTarget;

        const original =
          button.textContent;

        const seen =
          new Set();

        let page = 1;
        let synced = 0;
        let activeCount = 0;
        let datedCount = 0;

        button.disabled = true;

        try {
          while (page <= 100) {
            button.textContent =
              `Syncing GHL… ${synced}`;

            const result =
              await api(
                '/api/players/sync-ghl',
                {
                  method:'POST',
                  body:{
                    page,
                    pageLimit:10
                  }
                }
              );

            if (
              result.signature &&
              seen.has(
                result.signature
              )
            ) {
              throw new Error(
                'GHL returned the same contact page twice. Sync stopped to prevent a loop.'
              );
            }

            if (
              result.signature
            ) {
              seen.add(
                result.signature
              );
            }

            synced +=
              Number(
                result.synced || 0
              );

            activeCount +=
              Number(
                result.active || 0
              );

            datedCount +=
              Number(
                result.withProgramStartDate ||
                0
              );

            if (
              Array.isArray(
                result.errors
              ) &&
              result.errors.length
            ) {
              console.warn(
                'GHL sync warnings:',
                result.errors
              );
            }

            if (
              !result.hasMore
            ) {
              break;
            }

            page =
              Number(
                result.nextPage ||
                page + 1
              );
          }

          toast(
            `GHL sync complete: ${synced} contacts, ${activeCount} active, ${datedCount} with Program Start Date.`
          );

          await renderSixthWeek();
        }
        catch (err) {
          button.disabled = false;
          button.textContent = original;

          toast(
            err?.message ||
            'Could not sync GHL players',
            'error'
          );
        }
      }
    );
  document.querySelector('#connect-google')
    ?.addEventListener('click',connectGoogle);

  document.querySelector('#edit-week6-template')
    ?.addEventListener(
      'click',
      ()=>openTemplateModal(tpl)
    );

  document.querySelectorAll('.week6-link').forEach(b=>{
    b.onclick=()=>{
      const player=active.find(x=>x.id===b.dataset.id);
      if(player)openSixthWeekLinkModal(player);
    };
  });

  document.querySelectorAll('.week6-remind').forEach(b=>{
    b.onclick=()=>{
      const player=active.find(x=>x.id===b.dataset.id);
      if(player)openSixthWeekLinkModal(player,true);
    };
  });
}
function openSixthWeekLinkModal(player,sendAfter=false){
  modal(`Jaden availability ${esc(player.first_name)} ${esc(player.last_name)}`,`<form id="week6-availability-form"><div class="field"><label>Jadens current timezone</label><select id="week6-timezone">${timezoneOptions()}</select><small class="muted">Jaden can change this each time he travels.</small></div><div class="field"><label>Times Jaden is available</label><div id="week6-slots" class="slot-entry-list"><input class="week6-slot" type="datetime-local" required><input class="week6-slot" type="datetime-local"><input class="week6-slot" type="datetime-local"></div><button type="button" class="ghost-btn" id="add-week6-slot">+ Add another time</button></div><p class="muted">The player booking page will show only these available times and will identify Jadens selected timezone.</p><button class="primary-btn full">Create player link${sendAfter?' & send reminder':''}</button></form>`);
  document.querySelector('#add-week6-slot').onclick=()=>document.querySelector('#week6-slots').insertAdjacentHTML('beforeend','<input class="week6-slot" type="datetime-local">');
  document.querySelector('#week6-availability-form').onsubmit=async e=>{e.preventDefault();const availability=[...document.querySelectorAll('.week6-slot')].map(x=>x.value).filter(Boolean);const r=await api('/api/sixth-week/links',{method:'POST',body:{playerId:player.id,timezone:val('week6-timezone'),availability}});if(sendAfter){await api('/api/sixth-week/remind',{method:'POST',body:{playerId:player.id,bookingUrl:r.url}});toast('6th-week reminder sent or queued');}await navigator.clipboard?.writeText(r.url).catch(()=>{});closeModal();modal('6th-week player link',`<div class="field"><label>Player link</label><input value="${escAttr(r.url)}" readonly></div><p class="muted">Jaden timezone: <strong>${esc(r.timezone)}</strong> ${r.slots.length} selected time(s) Expires ${dateTime(r.expiresAt)}</p><button class="secondary-btn" id="copy-week6">Copy link</button>${sendAfter?'<span class="badge good" style="margin-left:8px">Reminder sent/queued</span>':''}`);document.querySelector('#copy-week6')?.addEventListener('click',async()=>{await navigator.clipboard?.writeText(r.url);toast('Link copied');});};
}
async function connectGoogle(){const r=await api('/api/google/connect',{method:'POST',body:{}});window.location.href=r.url;}
function openTemplateModal(t){modal('Edit reminder email',`<form id="template-form"><div class="field"><label>Subject</label><input id="tpl-subject" value="${escAttr(t.subject)}" required></div><div class="field"><label>Message</label><textarea id="tpl-body" style="min-height:220px">${esc(t.body)}</textarea></div><p class="muted">Available fields: {{first_name}}, {{last_name}}, {{email}}, {{booking_link}}, {{due_date}}, {{notes}}</p><button class="primary-btn full">Save template</button></form>`);document.querySelector('#template-form').onsubmit=async e=>{e.preventDefault();await api(`/api/email-templates/${t.template_key}`,{method:'PATCH',body:{subject:val('tpl-subject'),body:val('tpl-body')}});closeModal();toast('Template saved');loadCurrentTab();};}

async function renderPayments(){
  const [d,t]=await Promise.all([api('/api/payments'),api('/api/email-templates').catch(()=>({templates:[]}))]),c=document.querySelector('#content'),tpl=t.templates.find(x=>x.template_key==='payment');
  c.innerHTML=`<div class="page-head"><div><h2>Payment reminders</h2><p>Automatic cadence: 3 days before, due date, then daily overdue unless a promised date is entered. Use <strong>Fully paid</strong> to set the player's GHL Payment Status to <strong>Paid in Full</strong> and stop payment reminders.</p></div><div class="actions">${tpl?'<button class="ghost-btn" id="edit-payment-template">Edit email template</button>':''}<button class="primary-btn" id="new-payment">+ Add payment</button></div></div><div class="table-wrap"><table><thead><tr><th>Player</th><th>Due</th><th>Promised</th><th>Status</th><th>Amount</th><th>Last reminder sent</th><th>View notes</th><th>Updated</th><th>Actions</th></tr></thead><tbody>${d.payments.map(p=>`<tr><td><strong>${esc(p.first_name)} ${esc(p.last_name)}</strong><br><small>${esc(p.email||'')}</small></td><td>${dateOnly(p.due_date)}</td><td>${p.promised_payment_date?dateOnly(p.promised_payment_date):'”'}</td><td>${statusBadge(p.status)}</td><td>${p.amount_cents?`${esc(p.currency)} ${(p.amount_cents/100).toFixed(2)}`:'”'}</td><td>${p.last_reminder_at?dateTime(p.last_reminder_at):'Never'}</td><td><button class="ghost-btn view-notes" data-id="${p.id}">View notes</button></td><td><span class="timestamp">${dateTime(p.updated_at)}</span></td><td><div class="actions"><button class="secondary-btn edit-payment" data-id="${p.id}">Edit</button>${p.status==='paid'?'<button class="secondary-btn" type="button" disabled>Fully paid</button>':`<button class="secondary-btn pay-full" data-id="${p.id}" type="button">Fully paid</button><button class="primary-btn pay-remind" data-id="${p.id}" type="button">Send reminder</button>`}</div></td></tr>`).join('')||'<tr><td colspan="9">No payment schedules.</td></tr>'}</tbody></table></div>`;
  document.querySelector('#new-payment').onclick=()=>openPaymentModal();
  document.querySelector('#edit-payment-template')?.addEventListener('click',()=>openTemplateModal(tpl));
  document.querySelectorAll('.edit-payment').forEach(b=>b.onclick=()=>openPaymentModal(d.payments.find(x=>x.id===b.dataset.id)));
  document.querySelectorAll('.view-notes').forEach(b=>b.onclick=()=>{const p=d.payments.find(x=>x.id===b.dataset.id);modal('Payment notes',`<p style="white-space:pre-wrap">${esc(p.notes||'No notes added.')}</p>`);});
  document.querySelectorAll('.pay-remind').forEach(b=>b.onclick=async()=>{await api(`/api/payments/${b.dataset.id}/remind`,{method:'POST',body:{}});toast('Payment reminder sent or queued');renderPayments();});
  document.querySelectorAll('.pay-full').forEach(b=>b.onclick=async()=>{
    const payment=d.payments.find(x=>x.id===b.dataset.id);
    if(!payment)return;
    const name=`${payment.first_name||''} ${payment.last_name||''}`.trim()||'this player';
    if(!confirm(`Mark ${name} as fully paid?\n\nThis will set the GHL Payment Status custom field to "Paid in Full" and stop future payment reminders.`))return;
    const original=b.textContent;
    b.disabled=true;
    b.textContent='Updating GHL…';
    try{
      await api(`/api/payments/${b.dataset.id}/paid-in-full`,{method:'POST',body:{}});
      toast('Marked fully paid in Futxperform and GHL');
      await renderPayments();
    }catch(err){
      b.disabled=false;
      b.textContent=original;
      toast(err?.message||'Could not update GHL Payment Status','error');
    }
  });
}

async function openPaymentModal(payment=null){
  modal(payment?'Edit payment':'Add payment',`<form id="payment-form">${payment?`<div class="field"><label>Player</label><input value="${escAttr(`${payment.first_name||''} ${payment.last_name||''}`.trim())}" readonly></div>`:`<div class="grid cols-2"><div class="field autocomplete-wrap"><label>Player name</label><input id="p-player-name" required autocomplete="off" placeholder="Start typing a GHL player name"><input id="p-player-id" type="hidden"><div id="payment-player-suggest" class="suggestions"></div></div><div class="field"><label>Player email</label><input id="p-player-email" type="email" required placeholder="Auto-filled from GHL"></div></div>`}<div class="grid cols-2"><div class="field"><label>Due date</label><input id="p-due" type="date" value="${payment?.due_date||''}" required></div><div class="field"><label>Promised payment date</label><input id="p-promise" type="date" value="${payment?.promised_payment_date||''}"></div></div><div class="grid cols-2"><div class="field"><label>Amount</label><input id="p-amount" type="number" step="0.01" value="${payment?.amount_cents?payment.amount_cents/100:''}"></div><div class="field"><label>Status</label><select id="p-status">${['pending','promised','paid','overdue','waived'].map(s=>`<option ${payment?.status===s?'selected':''}>${s}</option>`).join('')}</select></div></div><div class="field"><label>Notes</label><textarea id="p-notes">${esc(payment?.notes||'')}</textarea></div><button class="primary-btn full">Save</button></form>`);

  if(!payment){
    const nameInput=document.querySelector('#p-player-name');
    const emailInput=document.querySelector('#p-player-email');
    const playerIdInput=document.querySelector('#p-player-id');
    const box=document.querySelector('#payment-player-suggest');
    const normalizeName=s=>String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
    let timer;

    nameInput.oninput=()=>{
      clearTimeout(timer);
      playerIdInput.value='';
      emailInput.value='';

      timer=setTimeout(async()=>{
        const q=nameInput.value.trim();

        if(q.length<2){
          box.innerHTML='';
          return;
        }

        try{
          const r=await api(`/api/players/search?q=${encodeURIComponent(q)}`);
          const players=Array.isArray(r.players)?r.players:[];

          box.innerHTML=players.map(p=>{
            const fullName=`${p.first_name||''} ${p.last_name||''}`.trim();

            return `<button type="button"
              class="suggestion"
              data-id="${escAttr(p.id)}"
              data-name="${escAttr(fullName)}"
              data-email="${escAttr(p.email||'')}">
                <strong>${esc(fullName)}</strong>
                <small>${esc(p.email||'No email in GHL')}</small>
              </button>`;
          }).join('') || '<div class="suggestion-empty">No matching GHL player.</div>';

          const exact=players.filter(
            p=>normalizeName(`${p.first_name||''} ${p.last_name||''}`)===normalizeName(q)
          );

          if(exact.length===1 && exact[0].email){
            playerIdInput.value=exact[0].id;
            emailInput.value=exact[0].email;
          }

          document.querySelectorAll('#payment-player-suggest .suggestion').forEach(b=>{
            b.onclick=()=>{
              playerIdInput.value=b.dataset.id;
              nameInput.value=b.dataset.name;
              emailInput.value=b.dataset.email;
              box.innerHTML='';
            };
          });

        }catch(err){
          box.innerHTML=`<div class="suggestion-empty">${esc(err?.message||'Could not search GHL')}</div>`;
        }
      },250);
    };
  }

  document.querySelector('#payment-form').onsubmit=async e=>{
    e.preventDefault();

    const body={
      dueDate:val('p-due'),
      promisedPaymentDate:val('p-promise')||'',
      amountCents:val('p-amount')
        ?Math.round(Number(val('p-amount'))*100)
        :null,
      status:val('p-status'),
      notes:val('p-notes')
    };

    if(payment){
      await api(`/api/payments/${payment.id}`,{
        method:'PATCH',
        body
      });
    }else{
      if(!val('p-player-id')){
        return toast(
          'Select a matching player from the GHL suggestions',
          'error'
        );
      }

      if(!val('p-player-email')){
        return toast(
          'The selected GHL contact does not have an email address',
          'error'
        );
      }

      await api('/api/payments',{
        method:'POST',
        body:{
          ...body,
          playerId:val('p-player-id'),
          playerName:val('p-player-name'),
          playerEmail:val('p-player-email')
        }
      });
    }

    closeModal();
    renderPayments();
  };
}
async function renderTasks(role){
  const d=await api('/api/tasks'),c=document.querySelector('#content'),canWork=['staff','trainee','admin'].includes(role),canPost=role!=='trainee',me=state.bootstrap.user.id;
  c.innerHTML=`<div class="page-head"><div><h2>${role==='staff'?'Shared task board':'Tasks'}</h2><p>Multiple staff can work on the same task. Notes and staff assignments are timestamped. Task pictures are kept while active and for at least 14 days after completion; closed task history is retained for 3 months.</p></div>${canPost?'<button class="primary-btn" id="new-task">+ Post task</button>':''}</div><div class="grid cols-3" style="margin-bottom:16px">${['open','ongoing','waiting_client'].map(s=>`<div class="card metric"><div class="label">${s==='waiting_client'?'waiting on Jaden':s.replace('_',' ')}</div><div class="number">${d.tasks.filter(t=>t.status===s).length}</div></div>`).join('')}</div><div class="table-wrap"><table><thead><tr><th>Task</th><th>Status</th><th>Staff currently on task</th><th>Due window</th><th>Latest note</th><th>Actions</th></tr></thead><tbody>${d.tasks.map(t=>{const ids=String(t.assignee_ids||'').split(',').filter(Boolean),mine=ids.includes(me),hasStaff=ids.length>0,closed=['done','cancelled'].includes(t.status);let work='';if(canWork&&!closed){work=mine?`<button class="secondary-btn" disabled>Claimed</button>`:hasStaff?`<button class="secondary-btn claim-task" data-id="${t.id}" data-mode="takeover">Take over</button>`:`<button class="secondary-btn claim-task" data-id="${t.id}" data-mode="claim">Claim</button>`;}return `<tr><td><strong>${esc(t.title)}</strong><br><small>${esc(t.description||'')}${t.project_name?`<br>Project: ${esc(t.project_name)}`:''}${t.photo_id?`<br><a class="ghost-btn inline" style="margin-top:7px;padding:6px 9px" href="/api/task-photos/${encodeURIComponent(t.photo_id)}" target="_blank" rel="noreferrer">View picture</a>${t.photo_purge_after?` <span class="timestamp">available until ${dateOnly(t.photo_purge_after)}</span>`:''}`:''}<br><span class="timestamp">Updated ${dateTime(t.updated_at)}</span></small></td><td>${statusBadge(t.status)}</td><td><strong>${esc(t.assignees||'Unassigned')}</strong></td><td>${t.due_at?dateOnly(t.due_at):'No due window'}</td><td>${t.latest_note?`${esc(t.latest_note)}<br><span class="timestamp">${dateTime(t.latest_note_at)}</span>`:'”'}</td><td><div class="actions">${work}<button class="ghost-btn task-notes-btn" data-id="${t.id}">Notes</button>${canWork&&!closed?`<button class="primary-btn done-task" data-id="${t.id}">Done</button>`:''}</div></td></tr>`}).join('')||'<tr><td colspan="6">No tasks.</td></tr>'}</tbody></table></div>`;
  document.querySelector('#new-task')?.addEventListener('click',openTaskModal);
  document.querySelectorAll('.claim-task').forEach(b=>b.onclick=async()=>{await api(`/api/tasks/${b.dataset.id}/claim`,{method:'POST',body:{mode:b.dataset.mode}});renderTasks(role);});
  document.querySelectorAll('.done-task').forEach(b=>b.onclick=async()=>{await api(`/api/tasks/${b.dataset.id}/update`,{method:'POST',body:{status:'done',message:'Marked done'}});renderTasks(role);});
  document.querySelectorAll('.task-notes-btn').forEach(b=>b.onclick=()=>openTaskNotesModal(d.tasks.find(x=>x.id===b.dataset.id),role));
}
async function openTaskModal(){
  const [staff,projects]=await Promise.all([api('/api/staff'),api('/api/projects').catch(()=>({projects:[]}))]);
  modal('Post a task',`<form id="task-form"><div class="field"><label>Task title</label><input id="t-title" required></div><div class="field"><label>Description</label><textarea id="t-desc"></textarea></div><div class="field"><label>Picture (optional)</label><input id="t-picture" type="file" accept="image/*"></div><p class="muted" style="margin-top:-6px">Image only, maximum 8 MB. The picture stays available while the task is active and for at least 14 days after the task is marked done, then it is removed from Cloudflare storage automatically.</p><div class="grid cols-2"><div class="field"><label>Priority</label><select id="t-priority"><option>normal</option><option>high</option><option>urgent</option><option>low</option></select></div><div class="field"><label>Due</label><select id="t-due"><option value="">No due window</option><option value="tomorrow">Tomorrow</option><option value="within_week">Within the week</option><option value="next_week">Next week</option></select></div></div><div class="field"><label>Project</label><select id="t-project"><option value="">No project</option>${projects.projects.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div><div class="field"><label>Assign directly (optional)</label><select id="t-assignee"><option value="">Select affiliate...</option>${staff.staff.map(s=>`<option value="${s.id}">${esc(s.display_name)}</option>`).join('')}</select></div><label class="check-item"><input type="checkbox" id="t-client-action"> Jaden needs to take care of something</label><button class="primary-btn full" style="margin-top:14px">Post task</button></form>`);

  document.querySelector('#task-form').onsubmit=async e=>{
    e.preventDefault();

    const picture=document.querySelector('#t-picture').files[0];

    if(picture){
      if(!String(picture.type||'').startsWith('image/')){
        toast('Please choose an image file for the task picture','error');
        return;
      }

      if(picture.size>8*1024*1024){
        toast('Task picture must be 8 MB or smaller','error');
        return;
      }
    }

    const created=await api('/api/tasks',{
      method:'POST',
      body:{
        title:val('t-title'),
        description:val('t-desc'),
        priority:val('t-priority'),
        duePreset:val('t-due'),
        projectId:val('t-project')||null,
        assigneeIds:val('t-assignee')?[val('t-assignee')]:[],
        needsClientAction:document.querySelector('#t-client-action').checked
      }
    });

    if(picture){
      const form=new FormData();
      form.append('file',picture);

      try{
        await api(`/api/tasks/${created.id}/photo`,{
          method:'POST',
          body:form,
          form:true
        });
      }catch(err){
        closeModal();
        toast(`Task posted, but the picture could not be uploaded: ${err.message}`,'error');
        loadCurrentTab();
        return;
      }
    }

    closeModal();
    toast(picture?'Task and picture posted':'Task posted');
    loadCurrentTab();
  };
}
function openTaskUpdateModal(t){openTaskNotesModal(t,effectiveRole());}
async function openTaskNotesModal(t,role){
  const r=await api(`/api/tasks/${t.id}/updates`);const canUpdate=['admin','staff','trainee','client'].includes(role);
  modal(`Task notes ${esc(t.title)}`,`${t.photo_id?`<div class="card inset" style="margin-bottom:14px"><div class="actions" style="justify-content:space-between;align-items:center"><div><strong>Task picture</strong>${t.photo_purge_after?`<br><span class="timestamp">Available until ${dateOnly(t.photo_purge_after)}</span>`:'<br><span class="timestamp">Retained while this task is active</span>'}</div><a class="secondary-btn inline" href="/api/task-photos/${encodeURIComponent(t.photo_id)}" target="_blank" rel="noreferrer">Open picture</a></div><a href="/api/task-photos/${encodeURIComponent(t.photo_id)}" target="_blank" rel="noreferrer"><img src="/api/task-photos/${encodeURIComponent(t.photo_id)}" alt="${escAttr(t.photo_filename||'Task picture')}" style="display:block;width:100%;max-height:360px;object-fit:contain;margin-top:12px;border-radius:9px;background:#020303"></a></div>`:''}<div class="task-notes">${r.updates.map(u=>`<div class="update-post"><div><strong>${esc(u.display_name)}</strong><span>${dateTime(u.created_at)}</span></div><p>${esc(u.message)}</p>${u.status_to?statusBadge(u.status_to):''}</div>`).join('')||'<p class="muted">No notes yet.</p>'}</div>${canUpdate?`<form id="task-note-form" style="margin-top:16px"><div class="field"><label>Add note</label><textarea id="task-note-body" required placeholder="What changed on this task?"></textarea></div><button class="primary-btn full">Post note</button></form>`:''}`,true);
  document.querySelector('#task-note-form')?.addEventListener('submit',async e=>{e.preventDefault();await api(`/api/tasks/${t.id}/update`,{method:'POST',body:{status:t.status,message:val('task-note-body')}});closeModal();renderTasks(role);});
}
async function renderProjects(){
  state.projectId=null;
  const d=await api('/api/projects'),c=document.querySelector('#content'),canManage=['admin','staff'].includes(effectiveRole());
  c.innerHTML=`<div class="page-head"><div><h2>Projects</h2><p>Open a project for a full workspace with project tasks, staff updates and current project staff.</p></div>${canManage?'<button class="primary-btn" id="new-project">+ Project</button>':''}</div><div class="grid cols-3">${d.projects.map(p=>`<button class="card project-card open-project" data-id="${p.id}"><div class="actions" style="justify-content:space-between"><h3>${esc(p.name)}</h3>${statusBadge(p.status)}</div><p class="muted">${esc(p.description||'No project goal added')}</p><p><strong>${p.open_tasks||0}</strong> open task(s) <strong>${p.update_count||0}</strong> staff update(s)</p><span class="timestamp">Updated ${dateTime(p.updated_at)}</span></button>`).join('')||'<div class="card">No projects yet.</div>'}</div>`;
  document.querySelector('#new-project')?.addEventListener('click',openProjectModal);document.querySelectorAll('.open-project').forEach(b=>b.onclick=()=>navigateProject(b.dataset.id));
}

function openProjectModal(){
  modal('New project',`<form id="project-form"><div class="field"><label>Project name</label><input id="pr-name" required></div><div class="field"><label>Project goal / what to achieve</label><textarea id="pr-desc" required placeholder="Describe the outcome the team should achieve"></textarea></div><div class="grid cols-2"><div class="field"><label>Status</label><select id="pr-status"><option value="ongoing">ongoing</option><option value="blocked">blocked</option></select></div><div class="field"><label>Due</label><select id="pr-due"><option value="">No due window</option><option value="tomorrow">Tomorrow</option><option value="within_week">Within the week</option><option value="next_week">Next week</option></select></div></div><button class="primary-btn full">Create project</button></form>`);
  document.querySelector('#project-form').onsubmit=async e=>{e.preventDefault();await api('/api/projects',{method:'POST',body:{name:val('pr-name'),description:val('pr-desc'),status:val('pr-status'),duePreset:val('pr-due')}});closeModal();renderProjects();};
}
async function openProjectDetail(id){navigateProject(id);}
function navigateProject(id){state.projectId=id;state.tab='projects';history.pushState({projectId:id},'',`${location.pathname}?project=${encodeURIComponent(id)}`);renderProjectPage(id);}
async function renderProjectPage(id){
  const c=document.querySelector('#content');c.innerHTML='<div class="card">Loading project</div>';
  const d=await api(`/api/projects/${id}`),p=d.project,canManage=['admin','staff'].includes(effectiveRole());
  c.innerHTML=`<div class="project-page"><div class="project-page-head"><button class="ghost-btn" id="project-back"> Back to Projects</button><div class="actions">${statusBadge(p.status)}${canManage?'<button class="secondary-btn" id="edit-project">Edit project</button>':''}</div></div><div class="project-hero"><p class="eyebrow">Project</p><h2>${esc(p.name)}</h2><p>${esc(p.description||'No project goal / achievement target has been added.')}</p><span class="timestamp">Updated ${dateTime(p.updated_at)}</span></div><section class="project-section"><div class="section-title"><div><h3>Project Tasks</h3><p>What needs to be achieved for this project.</p></div></div><div class="project-task-list">${d.tasks.map(t=>`<div class="project-task-row"><div><strong>${esc(t.title)}</strong><p>${esc(t.description||'No task description / achievement target added.')}</p><small>${esc(t.assignees||'Unassigned')} Updated ${dateTime(t.updated_at)}</small></div>${statusBadge(t.status)}</div>`).join('')||'<p class="muted">No linked project tasks yet.</p>'}</div></section><div class="project-workspace-grid"><section class="project-section"><h3>Staff Update Channel</h3><div class="update-channel project-channel">${d.updates.map(u=>`<div class="update-post"><div><strong>${esc(u.display_name)}</strong><span>${dateTime(u.created_at)}</span></div><p>${esc(u.body)}</p></div>`).join('')||'<p class="muted">No staff updates yet.</p>'}</div></section><aside class="project-section"><h3>Staff Currently on Project</h3><div class="availability-list">${(d.staff||[]).map(st=>`<div class="availability-row"><div><strong>${esc(st.display_name)}</strong><small>${esc(roleLabel(st.role))}</small></div>${presenceChip(st)}</div>`).join('')||'<p class="muted">No staff are assigned to open project tasks.</p>'}</div></aside></div><section class="project-section project-post-update"><h3>Post Project Update</h3><form id="project-update-form"><div class="field"><label>Update</label><textarea id="project-update-body" required placeholder="What did you complete, change or learn while working on this project?"></textarea></div><button class="primary-btn">Post project update</button></form></section></div>`;
  document.querySelector('#project-back').onclick=()=>{state.projectId=null;history.pushState({},'',location.pathname);renderProjects();};document.querySelector('#edit-project')?.addEventListener('click',()=>openProjectEditModal(p));document.querySelector('#project-update-form').onsubmit=async e=>{e.preventDefault();await api(`/api/projects/${id}/updates`,{method:'POST',body:{body:val('project-update-body')}});toast('Project update posted');renderProjectPage(id);};
}

function openProjectEditModal(p){modal(`Edit ${esc(p.name)}`,`<form id="project-edit-form"><div class="field"><label>Name</label><input id="pre-name" value="${escAttr(p.name)}" required></div><div class="field"><label>Description</label><textarea id="pre-desc">${esc(p.description||'')}</textarea></div><div class="grid cols-2"><div class="field"><label>Status</label><select id="pre-status">${['ongoing','blocked','completed','archived'].map(s=>`<option value="${s}" ${p.status===s?'selected':''}>${s}</option>`).join('')}</select></div><div class="field"><label>New due window</label><select id="pre-due"><option value="">Keep current due date</option><option value="tomorrow">Tomorrow</option><option value="within_week">Within the week</option><option value="next_week">Next week</option></select></div></div><button class="primary-btn full">Save project</button></form>`);document.querySelector('#project-edit-form').onsubmit=async e=>{e.preventDefault();const body={name:val('pre-name'),description:val('pre-desc'),status:val('pre-status')};if(val('pre-due'))body.duePreset=val('pre-due');await api(`/api/projects/${p.id}`,{method:'PATCH',body});closeModal();renderProjects();};}


async function renderPlayerActivity(){
  const c=document.querySelector('#content'),type=state.playerActivityTab||'signed',canManage=['admin','client'].includes(effectiveRole());
  const query=new URLSearchParams({activity:type});if(state.playerSearch)query.set('q',state.playerSearch);
  const data=await api(`/api/players?${query.toString()}`),players=data.players||[];
  c.innerHTML=`<div class="page-head"><div><h2>Player Activity</h2><p>Track signed and trial players, notes, photos, CVs, videos and Transfermarkt profiles.</p></div>${canManage?`<button class="primary-btn" id="new-player-activity">+ Add ${type==='signed'?'signed':'trial'} player</button>`:''}</div><div class="subtabs"><button class="${type==='signed'?'active':''}" data-player-tab="signed">Signed</button><button class="${type==='trial'?'active':''}" data-player-tab="trial">Trial</button></div><form class="toolbar player-searchbar" id="player-search-form"><input id="player-search-input" value="${escAttr(state.playerSearch)}" placeholder="Search name, email, country, division or notes"><button class="secondary-btn">Search</button>${state.playerSearch?'<button class="ghost-btn" type="button" id="clear-player-search">Clear</button>':''}</form><div class="table-wrap" style="margin-top:14px"><table><thead><tr><th>Player</th><th>Email</th><th>Country</th><th>Division</th><th>Notes</th><th>CV</th><th>Video</th><th>Transfermarkt</th><th>${type==='signed'?'Signed':'Status'}</th><th>Updated</th><th>Actions</th></tr></thead><tbody>${players.map(p=>`<tr><td><strong>${esc(p.first_name)} ${esc(p.last_name)}</strong></td><td>${esc(p.email||'”')}</td><td>${esc(p.country||'”')}</td><td>${esc(p.division||'”')}</td><td><div class="notes-cell">${esc(p.notes||'”')}</div></td><td>${resourceLinkButtons(p.cv_url)}</td><td>${resourceLinkButtons(p.video_url)}</td><td>${resourceLinkButtons(p.transfermarkt_url)}</td><td>${type==='signed'?dateOnly(p.signed_at):'<span class="badge warn">Trial</span>'}</td><td>${dateTime(p.updated_at)}</td><td><div class="actions"><button class="secondary-btn player-photos" data-id="${p.id}">Photos (${Number(p.photo_count||0)})</button>${canManage?`<button class="ghost-btn upload-player-photo" data-id="${p.id}">Upload photo</button><button class="secondary-btn edit-player-activity" data-id="${p.id}">Edit</button>`:''}</div></td></tr>`).join('')||`<tr><td colspan="11">No ${type} players found.</td></tr>`}</tbody></table></div>`;
  document.querySelectorAll('[data-player-tab]').forEach(b=>b.onclick=()=>{state.playerActivityTab=b.dataset.playerTab;state.playerSearch='';renderPlayerActivity();});
  document.querySelector('#player-search-form').onsubmit=e=>{e.preventDefault();state.playerSearch=val('player-search-input').trim();renderPlayerActivity();};
  document.querySelector('#clear-player-search')?.addEventListener('click',()=>{state.playerSearch='';renderPlayerActivity();});
  document.querySelector('#new-player-activity')?.addEventListener('click',()=>openPlayerActivityModal(null,type));
  document.querySelectorAll('.edit-player-activity').forEach(b=>b.onclick=()=>openPlayerActivityModal(players.find(x=>x.id===b.dataset.id),type));
  document.querySelectorAll('.player-photos').forEach(b=>b.onclick=()=>openPlayerPhotosModal(players.find(x=>x.id===b.dataset.id)));
  document.querySelectorAll('.upload-player-photo').forEach(b=>b.onclick=()=>openPlayerPhotoUploadModal(players.find(x=>x.id===b.dataset.id)));
  bindCopyLinks();
}

async function openPlayerPhotosModal(player){
  const d=await api(`/api/players/${player.id}/photos`),canManage=['admin','client'].includes(effectiveRole());
  modal(`${esc(player.first_name)} ${esc(player.last_name)}  Photos`,`<div class="player-photo-head"><p class="muted">Uploaded player photos remain attached to this player record.</p>${canManage?'<button class="primary-btn" id="gallery-upload-photo">+ Upload photo</button>':''}</div><div class="player-photo-grid">${d.photos.map(photo=>`<article class="player-photo-card"><a href="/api/player-photos/${photo.id}" target="_blank" rel="noreferrer"><img src="/api/player-photos/${photo.id}" alt="${escAttr(photo.filename)}"></a><div><strong>${esc(photo.filename)}</strong><small>${esc(photo.uploaded_by||'Unknown')}  ${dateTime(photo.created_at)}</small>${canManage?`<button class="danger-link delete-player-photo" data-id="${photo.id}">Delete photo</button>`:''}</div></article>`).join('')||'<div class="empty-photo-state">No photos uploaded yet.</div>'}</div>`,'modal-wide');
  document.querySelector('#gallery-upload-photo')?.addEventListener('click',()=>{closeModal();openPlayerPhotoUploadModal(player);});
  document.querySelectorAll('.delete-player-photo').forEach(b=>b.onclick=async()=>{if(confirm('Delete this player photo?')){await api(`/api/player-photos/${b.dataset.id}`,{method:'DELETE'});closeModal();await openPlayerPhotosModal(player);}});
}

function openPlayerPhotoUploadModal(player){
  modal(`Upload photo ${esc(player.first_name)} ${esc(player.last_name)}`,`<form id="player-photo-form"><div class="field"><label>Player photo</label><input id="player-photo-file" type="file" accept="image/*" required></div><p class="muted">JPG, PNG, WEBP and other browser-supported image formats. Maximum 12 MB.</p><button class="primary-btn full">Upload photo</button></form>`);
  document.querySelector('#player-photo-form').onsubmit=async e=>{e.preventDefault();const file=document.querySelector('#player-photo-file').files[0];if(!file)return;const form=new FormData();form.append('file',file);await api(`/api/players/${player.id}/photos`,{method:'POST',body:form,form:true});closeModal();toast('Player photo uploaded');renderPlayerActivity();};
}

function openPlayerModal(signed=false){openPlayerActivityModal(null,signed?'signed':'trial');}
function openSignedPlayerModal(){openPlayerActivityModal(null,'signed');}
function openSignedPlayerEditModal(p){openPlayerActivityModal(p,p?.activity_type||'signed');}
function openPlayerActivityModal(player=null,type='signed'){
  const activity=player?.activity_type||type;
  modal(player?'Edit player activity':`Add ${activity} player`,`<form id="player-activity-form"><div class="grid cols-2"><div class="field"><label>First name</label><input id="pa-first" value="${escAttr(player?.first_name||'')}" required></div><div class="field"><label>Last name</label><input id="pa-last" value="${escAttr(player?.last_name||'')}"></div></div><div class="field"><label>Email</label><input id="pa-email" type="email" value="${escAttr(player?.email||'')}"></div><div class="grid cols-2"><div class="field"><label>Country</label><input id="pa-country" value="${escAttr(player?.country||'')}"></div><div class="field"><label>Division</label><input id="pa-division" value="${escAttr(player?.division||'')}"></div></div><div class="field"><label>Notes</label><textarea id="pa-notes">${esc(player?.notes||'')}</textarea></div><div class="field"><label>CV link</label><input id="pa-cv" type="url" value="${escAttr(player?.cv_url||'')}" placeholder="https://..."></div><div class="field"><label>Video link</label><input id="pa-video" type="url" value="${escAttr(player?.video_url||'')}" placeholder="https://..."></div><div class="field"><label>Transfermarkt link</label><input id="pa-transfermarkt" type="url" value="${escAttr(player?.transfermarkt_url||'')}" placeholder="https://..."></div><div class="grid cols-2"><div class="field"><label>Player type</label><select id="pa-type"><option value="signed" ${activity==='signed'?'selected':''}>Signed</option><option value="trial" ${activity==='trial'?'selected':''}>Trial</option></select></div><div class="field" id="signed-date-field"><label>Signed date</label><input id="pa-signed" type="date" value="${escAttr(player?.signed_at||new Date().toISOString().slice(0,10))}"></div></div><div class="field"><label>Program start date</label><input id="pa-start" type="date" value="${escAttr(player?.program_start_date||'')}"></div><button class="primary-btn full">Save player activity</button></form>`);
  const toggleSigned=()=>document.querySelector('#signed-date-field').style.display=val('pa-type')==='signed'?'grid':'none';document.querySelector('#pa-type').onchange=toggleSigned;toggleSigned();
  document.querySelector('#player-activity-form').onsubmit=async e=>{e.preventDefault();const activityType=val('pa-type'),body={firstName:val('pa-first'),lastName:val('pa-last'),email:val('pa-email'),country:val('pa-country'),division:val('pa-division'),notes:val('pa-notes'),cvUrl:val('pa-cv'),videoUrl:val('pa-video'),transfermarktUrl:val('pa-transfermarkt'),activityType,signedAt:activityType==='signed'?val('pa-signed'):null,programStartDate:val('pa-start')||null,status:activityType==='trial'?'lead':'active'};if(player)await api(`/api/players/${player.id}`,{method:'PATCH',body});else await api('/api/players',{method:'POST',body});state.playerActivityTab=activityType;closeModal();renderPlayerActivity();};
}
function openOpportunityModal(o,players){modal(o?'Edit opportunity':'Add opportunity',`<form id="opp-form"><div class="field"><label>Name</label><input id="o-name" value="${escAttr(o?.name||'')}" required></div><div class="field"><label>Player</label><select id="o-player"><option value="">No player linked</option>${players.map(p=>`<option value="${p.id}" ${o?.player_id===p.id?'selected':''}>${esc(p.first_name)} ${esc(p.last_name)}</option>`).join('')}</select></div><div class="grid cols-2"><div class="field"><label>Stage</label><input id="o-stage" value="${escAttr(o?.stage_name||'')}"></div><div class="field"><label>Status</label><select id="o-status">${['open','closed','signed','lost'].map(s=>`<option value="${s}" ${o?.status===s?'selected':''}>${s}</option>`).join('')}</select></div></div><div class="grid cols-2"><div class="field"><label>Country (when signed)</label><input id="o-country" value="${escAttr(o?.country||'')}"></div><div class="field"><label>Division (when signed)</label><input id="o-division" value="${escAttr(o?.division||'')}"></div></div><button class="primary-btn full">Save opportunity</button></form>`);document.querySelector('#opp-form').onsubmit=async e=>{e.preventDefault();const b={name:val('o-name'),playerId:val('o-player')||null,stageName:val('o-stage'),status:val('o-status'),country:val('o-country'),division:val('o-division')};if(o)await api(`/api/opportunities/${o.id}`,{method:'PATCH',body:b});else await api('/api/opportunities',{method:'POST',body:b});closeModal();renderPlayerActivity();};}

async function renderAttendance(){
  const d=await api('/api/attendance'),c=document.querySelector('#content'),all=['admin','client'].includes(effectiveRole());
  c.innerHTML=`<div class="page-head"><div><h2>Attendance</h2><p>Shows the previous bi-weekly period through the current bi-weekly period (latest 28 days).</p></div>${all?'':`<div class="actions"><button class="primary-btn" id="clock-in">I'm In</button><button class="secondary-btn" id="break-start">Break</button><button class="secondary-btn" id="break-end">Back</button><button class="danger-btn" id="clock-out">I'm Out</button></div>`}</div>${all?`<div class="card" style="margin-bottom:16px"><h3>Attendance standing</h3><div class="availability-list">${d.standing.map(st=>`<div class="availability-row"><div><strong>${esc(st.display_name)}</strong><small>${esc(roleLabel(st.role))} ${st.shifts_28d||0} shift(s) across the visible bi-weekly periods</small></div><div>${presenceChip(st)}<br><span class="timestamp">Last in ${dateTime(st.last_clock_in)} Last out ${dateTime(st.last_clock_out)}</span></div></div>`).join('')}</div></div>`:''}<div class="table-wrap"><table><thead><tr><th>Staff</th><th>Date</th><th>Time in</th><th>Time out</th><th>Break</th><th>Total hours</th></tr></thead><tbody>${d.attendance.map(a=>`<tr><td>${esc(a.display_name)}</td><td>${dateOnly(a.shift_date)}</td><td>${dateTime(a.clock_in_at)}</td><td>${dateTime(a.clock_out_at)}</td><td>${a.total_break_minutes||0} min</td><td><strong>${formatMinutes(a.total_shift_minutes)}</strong></td></tr>`).join('')||'<tr><td colspan="6">No attendance records in the current/previous bi-weekly periods.</td></tr>'}</tbody></table></div>`;
  document.querySelector('#clock-in')?.addEventListener('click',async()=>{await api('/api/attendance/clock-in',{method:'POST',body:{}});state.bootstrap=await api('/api/bootstrap');renderShell();});document.querySelector('#break-start')?.addEventListener('click',async()=>{await api('/api/attendance/break-start',{method:'POST',body:{}});state.bootstrap=await api('/api/bootstrap');renderShell();});document.querySelector('#break-end')?.addEventListener('click',async()=>{await api('/api/attendance/break-end',{method:'POST',body:{}});state.bootstrap=await api('/api/bootstrap');renderShell();});document.querySelector('#clock-out')?.addEventListener('click',()=>openClockOutModal());
}

function openClockOutModal(){modal('End shift',`<form id="clockout-form"><div class="field"><label>EOD summary</label><textarea id="clockout-summary" placeholder="Anything important to note before you finish?"></textarea></div><p class="muted">Your incomplete shift-list items will carry to tomorrow.</p><button class="danger-btn full">Clock out & save EOD</button></form>`);document.querySelector('#clockout-form').onsubmit=async e=>{e.preventDefault();await api('/api/attendance/clock-out',{method:'POST',body:{summary:val('clockout-summary')}});closeModal();renderAttendance();};}
function visibilityChoices(selected='admin,client,staff,trainee'){const set=new Set(String(selected||'').split(',').filter(Boolean));return `<div class="check-grid">${[['admin','Admin'],['client','Jaden'],['staff','Staff'],['trainee','Trainee']].map(([v,l])=>`<label class="check-item"><input type="checkbox" name="visibility-role" value="${v}" ${set.has(v)?'checked':''}>${l}</label>`).join('')}</div>`;}
function selectedVisibility(){const roles=[...document.querySelectorAll('[name="visibility-role"]:checked')].map(x=>x.value);return roles.length?roles:['admin','client','staff','trainee'];}
function visibilityBadges(v){return `<div style="display:flex;flex-direction:column;align-items:flex-start;gap:6px">${String(v||'admin,client,staff,trainee').split(',').filter(Boolean).map(r=>`<span class="badge gray">${esc(roleLabel(r))}</span>`).join('')} </div>`;}
function openUploadResourceModal(){modal('Upload shared file',`<form id="upload-resource-form"><div class="field"><label>File</label><input id="shared-file-input" type="file" required></div><div class="field"><label>Available to</label>${visibilityChoices()}</div><button class="primary-btn full">Upload & share</button></form>`);document.querySelector('#upload-resource-form').onsubmit=async e=>{e.preventDefault();const file=document.querySelector('#shared-file-input').files[0];if(!file)return;const form=new FormData();form.append('file',file);form.append('visibilityRoles',selectedVisibility().join(','));await api('/api/files',{method:'POST',body:form,form:true});closeModal();renderFiles();};}
function openLinkResourceModal(f=null){modal(f?'Edit shared link':'Add shared link',`<form id="shared-link-form"><div class="field"><label>Link name</label><input id="link-name" value="${escAttr(f?.filename||'')}" required></div><div class="field"><label>URL</label><input id="link-url" type="url" value="${escAttr(f?.external_url||'')}" required placeholder="https://..."></div><div class="field"><label>Available to</label>${visibilityChoices(f?.visibility_roles)}</div><button class="primary-btn full">${f?'Save link':'Share link'}</button></form>`);document.querySelector('#shared-link-form').onsubmit=async e=>{e.preventDefault();const body={name:val('link-name'),url:val('link-url'),filename:val('link-name'),externalUrl:val('link-url'),visibilityRoles:selectedVisibility()};if(f)await api(`/api/files/${f.id}`,{method:'PATCH',body});else await api('/api/files/links',{method:'POST',body});closeModal();renderFiles();};}
function openFileEditModal(f){modal('Edit shared file',`<form id="edit-file-form"><div class="field"><label>File name</label><input id="file-name" value="${escAttr(f.filename)}" required></div><div class="field"><label>Available to</label>${visibilityChoices(f.visibility_roles)}</div><button class="primary-btn full">Save</button></form>`);document.querySelector('#edit-file-form').onsubmit=async e=>{e.preventDefault();await api(`/api/files/${f.id}`,{method:'PATCH',body:{filename:val('file-name'),visibilityRoles:selectedVisibility()}});closeModal();renderFiles();};}
async function renderStaffStatus(){const d=await api('/api/dashboard'),c=document.querySelector('#content');c.innerHTML=`<div class="page-head"><div><h2>Staff status</h2><p>Current availability and last activity.</p></div></div><div class="availability-list card">${d.staff.map(s=>`<div class="availability-row"><div><strong>${esc(s.display_name)}</strong><small>${esc(s.email)} ${esc(s.role)}</small></div><div>${presenceChip(s)}<span class="timestamp">Last seen ${dateTime(s.last_seen_at)}</span></div></div>`).join('')}</div>`;}

function ensureEodAccordionStyles(){
  if(document.querySelector('#fxp-eod-accordion-style'))return;

  document.head.insertAdjacentHTML('beforeend',`
    <style id="fxp-eod-accordion-style">

      .eod-people{
        display:grid;
        gap:10px;
      }

      .eod-person{
        border:1px solid var(--line);
        border-radius:10px;
        background:#07090a;
        overflow:hidden;
      }

      .eod-person > summary{
        list-style:none;

        min-height:58px;
        padding:0 16px;

        display:flex;
        align-items:center;
        justify-content:space-between;
        gap:16px;

        cursor:pointer;

        color:#ffffff;
      }

      .eod-person > summary::-webkit-details-marker{
        display:none;
      }

      .eod-person > summary:hover{
        background:#0d1112;
      }

      .eod-person-summary-main{
        display:flex;
        align-items:center;
        gap:10px;
        min-width:0;
      }

      .eod-person-summary-main strong{
        font-size:14px;
        color:#ffffff;
      }

      .eod-person-meta{
        display:flex;
        align-items:center;
        gap:12px;
      }

      .eod-person-arrow{
        color:var(--gold-hi);
        font-size:20px;
        line-height:1;

        transition:transform .15s ease;
      }

      .eod-person[open] .eod-person-arrow{
        transform:rotate(90deg);
      }

      .eod-person-reports{
        display:grid;
        grid-template-columns:repeat(2,minmax(0,1fr));
        gap:12px;

        padding:12px;

        border-top:1px solid var(--line);

        background:#030505;
      }

      .eod-person-reports .eod-card{
        margin:0;
      }

      @media(max-width:900px){
        .eod-person-reports{
          grid-template-columns:1fr;
        }
      }

    </style>
  `);
}


async function renderEod(){

  ensureEodAccordionStyles();

  const d=await api('/api/eod'),
        c=document.querySelector('#content'),
        all=['admin','client'].includes(effectiveRole());

  const reports=Array.isArray(d.reports) ? d.reports : [];


  /* ========================================================
     ADMIN / JADEN VIEW
     Group reports by employee
     ======================================================== */

  if(all){

    const grouped=new Map();

    reports.forEach(r=>{

      const key=String(
        r.user_id ??
        r.userId ??
        r.email ??
        `${r.display_name||'Unknown'}|${r.role||''}`
      );

      if(!grouped.has(key)){
        grouped.set(key,{
          display_name:r.display_name||'Unknown',
          role:r.role,
          reports:[]
        });
      }

      grouped.get(key).reports.push(r);

    });


    const people=[...grouped.values()]
      .sort((a,b)=>
        String(a.display_name)
          .localeCompare(String(b.display_name))
      );


    c.innerHTML=`
      <div class="page-head">
        <div>
          <h2>End-of-day reports</h2>
          <p>
            Select an employee to view their daily
            time-in, time-out and activity reports.
          </p>
        </div>
      </div>

      <div class="eod-people">

        ${
          people.map(person=>{

            const dailyReports=[...person.reports]
              .sort((a,b)=>
                String(b.report_date||'')
                  .localeCompare(String(a.report_date||''))
              );

            return `
              <details class="eod-person">

                <summary>

                  <div class="eod-person-summary-main">

                    <strong>
                      ${esc(person.display_name)}
                    </strong>

                    <span class="badge gray">
                      ${esc(roleLabel(person.role))}
                    </span>

                  </div>

                  <div class="eod-person-meta">

                    <span class="timestamp">
                      ${dailyReports.length}
                      report${dailyReports.length===1?'':'s'}
                    </span>

                    <span class="eod-person-arrow">
                      ›
                    </span>

                  </div>

                </summary>


                <div class="eod-person-reports">

                  ${
                    dailyReports
                      .map(r=>eodCard(r,true))
                      .join('')
                  }

                </div>

              </details>
            `;

          }).join('')

          ||

          `<div class="card">
             No EOD activity captured for this week yet.
           </div>`
        }

      </div>
    `;

  }


  /* ========================================================
     NORMAL STAFF VIEW
     Keep existing personal EOD page
     ======================================================== */

  else{

    c.innerHTML=`
      <div class="page-head">

        <div>

          <h2>End-of-day reports</h2>

          <p>
            Your time-in, time-out and activity
            for the current week.
          </p>

        </div>

        <button
          class="primary-btn"
          id="save-eod"
        >
          Update today's EOD
        </button>

      </div>

      <div class="eod-grid">

        ${
          reports.map(r=>eodCard(r)).join('')

          ||

          `<div class="card">
             No EOD activity captured for this week yet.
           </div>`
        }

      </div>
    `;

  }


  document
    .querySelector('#save-eod')
    ?.addEventListener('click',openEodModal);

}
function eodCard(r,hideName=false){

  const a=r.activity||{};

  const done=(a.shiftPlan||[])
    .filter(x=>x.completed)
    .length;

  const total=(a.shiftPlan||[]).length;

  const other=a.auditActivity||[];


  const details=[

    ...(a.taskUpdates||[]).map(x=>`
      <div>
        <strong>${esc(x.title)}</strong>
        <small>
          ${esc(x.message)}
          ${dateTime(x.created_at)}
        </small>
      </div>
    `),

    ...(a.projectUpdates||[]).map(x=>`
      <div>
        <strong>${esc(x.name)}</strong>
        <small>
          ${esc(x.body)}
          ${dateTime(x.created_at)}
        </small>
      </div>
    `),

    ...other.map(x=>`
      <div>
        <strong>
          ${esc(
            String(x.action||'Activity')
              .replaceAll('.',' ')
          )}
        </strong>

        <small>
          ${esc(x.entity_type||'operation')}
          ${dateTime(x.created_at)}
        </small>
      </div>
    `)

  ];


  const header=hideName

    ? `
      <div
        class="actions"
        style="justify-content:space-between"
      >

        <div>

          <h3>
            ${dateOnly(r.report_date)}
          </h3>

          <span class="timestamp">
            Daily EOD report
          </span>

        </div>

      </div>
    `

    : `
      <div
        class="actions"
        style="justify-content:space-between"
      >

        <div>

          <h3>
            ${esc(r.display_name)}
          </h3>

          <span class="timestamp">
            ${dateOnly(r.report_date)}
          </span>

        </div>

        <span class="badge gray">
          ${esc(roleLabel(r.role))}
        </span>

      </div>
    `;


  return `
    <div class="card eod-card">

      ${header}


      <div class="eod-times">

        <div>
          <small>Time in</small>
          <strong>${timeOnly(r.clock_in_at)}</strong>
        </div>

        <div>
          <small>Time out</small>
          <strong>${timeOnly(r.clock_out_at)}</strong>
        </div>

        <div>
          <small>Shift plan</small>
          <strong>${done}/${total}</strong>
        </div>

      </div>


      ${
        r.summary
          ? `<p class="eod-summary">${esc(r.summary)}</p>`
          : ''
      }


      <div class="activity-summary">

        <span>
          ${(a.taskUpdates||[]).length}
          task update(s)
        </span>

        <span>
          ${(a.projectUpdates||[]).length}
          project update(s)
        </span>

        <span>
          ${(a.files||[]).length}
          file(s)
        </span>

        <span>
          ${other.length}
          other operation(s)
        </span>

      </div>


      <details>

        <summary>
          View activity
        </summary>

        <div class="mini-activity">

          ${
            details.join('')

            ||

            `<p class="muted">
               No detailed updates.
             </p>`
          }

        </div>

      </details>

    </div>
  `;
}
function openEodModal(){modal('Update todays EOD',`<form id="eod-form"><div class="field"><label>Overall shift summary</label><textarea id="eod-summary" required placeholder="What did you finish, what is ongoing, and what needs follow-up?"></textarea></div><button class="primary-btn full">Save EOD report</button></form>`);document.querySelector('#eod-form').onsubmit=async e=>{e.preventDefault();await api('/api/eod',{method:'POST',body:{summary:val('eod-summary')}});closeModal();renderEod();};}
async function renderWeeklyReport(){const d=await api('/api/reports/weekly'),c=document.querySelector('#content'),r=d.report?.data;if(!r){c.innerHTML=`<div class="card">No weekly report generated yet. Friday and Sunday scheduled summaries will appear here.</div>`;return;}const statuses=Object.fromEntries((r.statuses||[]).map(x=>[x.status,x.count]));c.innerHTML=`<div class="page-head"><div><h2>Weekly report</h2><p>${esc(r.weekStart)} ${esc(r.weekEnd)} Generated ${dateTime(d.report.created_at)}</p></div></div><div class="grid cols-4">${['open','ongoing','waiting_client','done'].map(k=>`<div class="card metric"><div class="label">${k==='waiting_client'?'waiting on Jaden':k.replace('_',' ')}</div><div class="number">${statuses[k]||0}</div></div>`).join('')}</div><div class="grid cols-2" style="margin-top:16px"><div class="card"><h3>Completed by staff</h3><div class="list">${(r.completedByStaff||[]).map(x=>`<div class="list-item"><strong>${esc(x.display_name)}</strong><span class="badge good">${x.count} done</span></div>`).join('')||'<p class="muted">No completed tasks.</p>'}</div></div><div class="card"><h3>Needs follow-up</h3><div class="list">${(r.followUps||[]).map(taskItemCompact).join('')||'<p class="muted">Nothing flagged.</p>'}</div></div></div><div class="card" style="margin-top:16px"><h3>Daily staff activity</h3><div class="eod-grid">${(r.dailyStaffReports||[]).map(x=>eodCard({...x,activity:typeof x.activity_json==='string'?JSON.parse(x.activity_json):x.activity})).join('')||'<p class="muted">No EOD reports in this weekly snapshot.</p>'}</div></div>`;}

async function renderFiles(){

  const d=await api('/api/files'),
        c=document.querySelector('#content'),
        role=effectiveRole();


  const visible=
    state.viewAs &&
    !['admin','client'].includes(role)

      ? d.files.filter(f=>
          String(
            f.visibility_roles ||
            'admin,client,staff,trainee'
          )
          .split(',')
          .includes(role)
        )

      : d.files;


  c.innerHTML=`

    <div class="page-head">

      <div>

        <h2>
          Shared files & links
        </h2>

        <p>
          Choose which roles can access each resource.
          Files can be viewed or downloaded;
          links can be opened or copied.
        </p>

      </div>


      <div class="actions">

        <button
          class="primary-btn"
          id="upload-file-btn"
        >
          + Upload file
        </button>

        <button
          class="secondary-btn"
          id="add-link"
        >
          + Add link
        </button>

      </div>

    </div>


    <form
      id="file-search-form"
      class="toolbar"
      style="margin-bottom:14px"
    >

      <input
        id="file-search-q"
        type="search"
        autocomplete="off"
        placeholder="Search files, links, staff, role or date..."
        style="min-width:300px;max-width:460px"
      >

      <button
        class="primary-btn"
        type="submit"
      >
        Search
      </button>

      <button
        class="ghost-btn"
        type="button"
        id="file-search-clear"
      >
        Clear
      </button>

    </form>


    <div class="table-wrap">

      <table id="shared-files-table">

        <thead>

          <tr>

            <th>Resource</th>
            <th>Type</th>
            <th>Available to</th>
            <th>Shared by</th>
            <th>Shared</th>
            <th>Last edit</th>
            <th>Actions</th>

          </tr>

        </thead>


        <tbody>

          ${
            visible.map(f=>{

              const link=
                f.resource_type==='link';

              return `

                <tr class="shared-file-row">

                  <td>

                    <strong>
                      ${esc(f.filename)}
                    </strong>

                    ${
                      link
                        ? ''
                        : `<br>
                           <small>
                             ${formatBytes(f.size_bytes||0)}
                           </small>`
                    }

                  </td>


                  <td>

                    ${
                      link
                        ? '<span class="badge gray">Link</span>'
                        : '<span class="badge gray">File</span>'
                    }

                  </td>


                  <td>
                    ${visibilityBadges(f.visibility_roles)}
                  </td>


                  <td>
                    ${esc(f.uploaded_by)}
                  </td>


                  <td>
                    ${dateTime(f.created_at)}
                  </td>


                  <td>

                    ${dateTime(
                      f.updated_at ||
                      f.created_at
                    )}

                    ${
                      f.updated_by
                        ? `<br>
                           <small>
                             ${esc(f.updated_by)}
                           </small>`
                        : ''
                    }

                  </td>


                  <td>

                    <div class="actions">

                      ${
                        link

                          ? `
                            <a
                              class="secondary-btn inline"
                              href="${escAttr(f.external_url||'#')}"
                              target="_blank"
                              rel="noreferrer"
                            >
                              Go
                            </a>

                            <button
                              class="ghost-btn copy-resource-link"
                              data-url="${escAttr(f.external_url||'')}"
                            >
                              Copy link
                            </button>

                            <button
                              class="ghost-btn edit-link"
                              data-id="${f.id}"
                            >
                              Edit
                            </button>
                          `

                          : `
                            <a
                              class="secondary-btn inline"
                              href="/api/files/${f.id}/view"
                              target="_blank"
                            >
                              View
                            </a>

                            <a
                              class="secondary-btn inline"
                              href="/api/files/${f.id}"
                            >
                              Download
                            </a>

                            <button
                              class="ghost-btn rename-file"
                              data-id="${f.id}"
                            >
                              Edit
                            </button>

                            <button
                              class="secondary-btn replace-file"
                              data-id="${f.id}"
                            >
                              Replace
                            </button>
                          `
                      }


                      <button
                        class="danger-btn delete-file"
                        data-id="${f.id}"
                      >
                        Remove
                      </button>

                    </div>

                  </td>

                </tr>
              `;

            }).join('')

            ||

            `<tr>
               <td colspan="7">
                 No shared resources available to this role.
               </td>
             </tr>`
          }


          <tr
            id="file-search-empty"
            hidden
          >
            <td colspan="7">
              No matching files or links.
            </td>
          </tr>

        </tbody>

      </table>

    </div>
  `;


  /* ========================================================
     FILE SEARCH
     ======================================================== */

  const runFileSearch=()=>{

    const q=
      (
        document
          .querySelector('#file-search-q')
          ?.value || ''
      )
      .trim()
      .toLowerCase();


    let matches=0;


    document
      .querySelectorAll('.shared-file-row')
      .forEach(row=>{

        const match=
          !q ||
          row.textContent
            .toLowerCase()
            .includes(q);


        row.style.display=
          match ? '' : 'none';


        if(match)matches++;

      });


    const empty=
      document.querySelector(
        '#file-search-empty'
      );


    if(empty){
      empty.hidden=
        !q || matches>0;
    }

  };


  document
    .querySelector('#file-search-form')
    .onsubmit=e=>{
      e.preventDefault();
      runFileSearch();
    };


  document
    .querySelector('#file-search-q')
    .addEventListener(
      'input',
      runFileSearch
    );


  document
    .querySelector('#file-search-clear')
    .onclick=()=>{

      document
        .querySelector('#file-search-q')
        .value='';

      runFileSearch();

      document
        .querySelector('#file-search-q')
        .focus();

    };


  /* ========================================================
     EXISTING FILE ACTIONS
     ======================================================== */

  document
    .querySelector('#upload-file-btn')
    .onclick=()=>openUploadResourceModal();


  document
    .querySelector('#add-link')
    .onclick=()=>openLinkResourceModal();


  document
    .querySelectorAll('.copy-resource-link')
    .forEach(b=>
      b.onclick=()=>
        copyText(
          b.dataset.url,
          'Link copied'
        )
    );


  document
    .querySelectorAll('.edit-link')
    .forEach(b=>
      b.onclick=()=>
        openLinkResourceModal(
          d.files.find(
            x=>x.id===b.dataset.id
          )
        )
    );


  document
    .querySelectorAll('.rename-file')
    .forEach(b=>
      b.onclick=()=>
        openFileEditModal(
          d.files.find(
            x=>x.id===b.dataset.id
          )
        )
    );


  document
    .querySelectorAll('.replace-file')
    .forEach(b=>
      b.onclick=()=>{

        const f=
          d.files.find(
            x=>x.id===b.dataset.id
          );


        modal(
          'Replace shared file',

          `
            <form id="replace-file-form">

              <p class="muted">

                This replaces
                <strong>
                  ${esc(f.filename)}
                </strong>
                while keeping the same
                shared-file record.

              </p>

              <div class="field">

                <label>
                  New file
                </label>

                <input
                  id="replacement-file"
                  type="file"
                  required
                >

              </div>

              <button
                class="primary-btn full"
              >
                Replace file
              </button>

            </form>
          `
        );


        document
          .querySelector(
            '#replace-file-form'
          )
          .onsubmit=async e=>{

            e.preventDefault();


            const file=
              document
                .querySelector(
                  '#replacement-file'
                )
                .files[0];


            if(!file)return;


            const form=
              new FormData();


            form.append(
              'file',
              file
            );


            await api(
              `/api/files/${f.id}`,
              {
                method:'PUT',
                body:form,
                form:true
              }
            );


            closeModal();

            renderFiles();

          };

      }
    );


  document
    .querySelectorAll('.delete-file')
    .forEach(b=>
      b.onclick=async()=>{

        if(
          confirm(
            'Remove this shared resource?'
          )
        ){

          await api(
            `/api/files/${b.dataset.id}`,
            {
              method:'DELETE'
            }
          );

          renderFiles();

        }

      }
    );

}
function ensureNotesStatusStyles(){
  if(document.querySelector('#fxp-notes-status-style'))return;

  document.head.insertAdjacentHTML('beforeend',`
    <style id="fxp-notes-status-style">

      .note-save-status{
        display:inline-flex;
        align-items:center;

        min-height:32px;

        margin-right:2px;

        color:#7f8b91 !important;

        font-size:10px !important;
        font-weight:400 !important;

        white-space:nowrap;

        letter-spacing:0 !important;
      }

      .note-save-status::before{
        content:'';
        width:6px;
        height:6px;

        margin-right:6px;

        border-radius:50%;

        background:#59656a;
      }

      .note-save-status.saving{
        color:#aeb7bb !important;
      }

      .note-save-status.saved{
        color:#7f8b91 !important;
      }

      .note-save-status.failed{
        color:#dc7777 !important;
      }

      @media(max-width:800px){
        .note-save-status{
          width:100%;
          margin-bottom:5px;
        }
      }

    </style>`
  );
}

async function renderNotes(){
  ensureNotesStatusStyles();
  const d=await api('/api/notes'),c=document.querySelector('#content'),note=d.note||{};
  c.innerHTML=`<div class="page-head"><div><h2>Notes</h2><p>Your private persistent scratchpad for work. It stays here until you edit or clear it.</p></div><div class="actions"><span class="note-save-status" id="note-save-status">${note.updated_at?`Saved ${dateTime(note.updated_at)}`:'Not saved yet'}</span><button class="secondary-btn" id="save-note-now">Save now</button><button class="danger-btn" id="clear-note">Clear</button></div></div><div class="card personal-notes-card"><textarea id="personal-notes" class="personal-notes-area" placeholder="Type anything you need while working">${esc(note.content||'')}</textarea><div class="notes-footer"><span class="muted">Private to your login. No daily or weekly reset.</span><span class="timestamp" id="note-char-count">${String(note.content||'').length.toLocaleString()} characters</span></div></div>`;
  const area=document.querySelector('#personal-notes'),status=document.querySelector('#note-save-status'),count=document.querySelector('#note-char-count');
  const save=async()=>{clearTimeout(state.noteSaveTimer);status.textContent='Saving';const r=await api('/api/notes',{method:'PATCH',body:{content:area.value}});status.textContent=`Saved ${dateTime(r.note.updated_at)}`;count.textContent=`${area.value.length.toLocaleString()} characters`;};
  area.addEventListener('input',()=>{count.textContent=`${area.value.length.toLocaleString()} characters`;status.textContent='Unsaved changes';clearTimeout(state.noteSaveTimer);state.noteSaveTimer=setTimeout(()=>save().catch(err=>{status.textContent='Save failed';toast(err.message,'error');}),700);});
  document.querySelector('#save-note-now').onclick=()=>save().then(()=>toast('Notes saved')).catch(err=>toast(err.message,'error'));
  document.querySelector('#clear-note').onclick=async()=>{if(!confirm('Clear your personal notes? This cannot be undone.'))return;clearTimeout(state.noteSaveTimer);await api('/api/notes',{method:'DELETE'});area.value='';count.textContent='0 characters';status.textContent='Notes cleared';toast('Notes cleared');};
}

async function renderMeetings(){
  const d=await api('/api/meetings'),c=document.querySelector('#content'),role=effectiveRole(),canSchedule=['client','admin'].includes(role);
  c.innerHTML=`<div class="page-head"><div><h2>Meetings</h2><p>${canSchedule?'Schedule any meeting by manually entering a recipient email. Every meeting is also placed on Jadens Google Calendar.':'Shared meeting view for staff.'}</p></div>${canSchedule?'<button class="primary-btn" id="manual-meeting">+ New meeting</button>':''}</div><div class="list">${d.meetings.map(m=>`<div class="list-item"><div><strong>${esc(m.title)}</strong><small>${dateTime(m.start_at)} ${esc(m.timezone||'')} ${esc(m.first_name)} ${esc(m.last_name)}<br><span class="timestamp">Recipient: ${esc(m.player_email_snapshot||m.email||'')}</span></small></div><div class="actions">${m.meet_url?`<a class="primary-btn inline" href="${escAttr(m.meet_url)}" target="_blank">Join</a>`:''}${canSchedule?`<button class="secondary-btn meeting-email" data-id="${m.id}">Send email</button>`:`<button class="secondary-btn room-presence" data-id="${m.id}">Who is inside?</button>`}</div></div>`).join('')||'<p class="muted">No meetings.</p>'}</div>`;
  document.querySelector('#manual-meeting')?.addEventListener('click',openManualMeetingModal);document.querySelectorAll('.meeting-email').forEach(b=>b.onclick=()=>openMeetingEmailModal(d.meetings.find(x=>x.id===b.dataset.id)));document.querySelectorAll('.room-presence').forEach(b=>b.onclick=async()=>{const r=await api(`/api/meetings/${b.dataset.id}/presence`);modal('Meeting room',r.participants.length?`<div class="availability-list">${r.participants.map(x=>`<div class="availability-row"><strong>${esc(x.displayName)}</strong><span class="badge good">In room</span></div>`).join('')}</div>`:'<p class="muted">No active participants detected.</p>');});
}
function openManualMeetingModal(){
  modal('New meeting',`<form id="manual-meeting-form"><div class="field"><label>Meeting title</label><input id="mm-title" required placeholder="e.g. Player follow-up"></div><div class="grid cols-2"><div class="field"><label>Recipient name</label><input id="mm-name" placeholder="Optional name"></div><div class="field"><label>Recipient email</label><input id="mm-email" type="email" required placeholder="person@email.com"></div></div><div class="grid cols-2"><div class="field"><label>Start date & time</label><input id="mm-start" type="datetime-local" required></div><div class="field"><label>Timezone</label><select id="mm-timezone">${timezoneOptions()}</select></div></div><div class="field"><label>Jaden Gasking calendar account</label><input value="futxperform@gmail.com" readonly></div><p class="muted">Meeting duration is automatically 60 minutes. The Google Calendar invite and Meet link are created under Jadens connected account.</p><button class="primary-btn full">Create meeting</button></form>`);
  document.querySelector('#manual-meeting-form').onsubmit=async e=>{e.preventDefault();const r=await api('/api/meetings',{method:'POST',body:{title:val('mm-title'),participantName:val('mm-name')||val('mm-email'),playerEmail:val('mm-email'),clientEmail:'futxperform@gmail.com',meetingType:'standard',startLocal:val('mm-start'),timezone:val('mm-timezone')}});closeModal();modal('Meeting scheduled',`<p><strong>${dateTime(r.startAt)}</strong> ${esc(r.timezone)}</p>${r.meetUrl?`<a class="primary-btn inline" href="${escAttr(r.meetUrl)}" target="_blank">Open Google Meet</a>`:''}`);};
}
function openMeetingEmailModal(m){
  modal(`Send meeting email ${esc(m.title)}`,`<form id="meeting-email-form"><div class="field"><label>Send to</label><input id="me-to" type="email" value="${escAttr(m.player_email_snapshot||m.email||'')}" required></div><div class="field"><label>Subject</label><input id="me-subject" value="${escAttr(`Futxperform meeting ${m.title}`)}" required></div><div class="field"><label>Email message</label><textarea id="me-message" style="min-height:220px" required>${esc(`Hi,\n\nThis is a reminder for ${m.title} on ${dateTime(m.start_at)} (${m.timezone||''}).\n${m.meet_url?`Google Meet: ${m.meet_url}`:''}\n\nFutxperform`)}</textarea></div><p class="muted">Sent from Jaden Gaskings connected <strong>futxperform@gmail.com</strong> account.</p><button class="primary-btn full">Send email</button></form>`);
  document.querySelector('#meeting-email-form').onsubmit=async e=>{e.preventDefault();await api(`/api/meetings/${m.id}/remind`,{method:'POST',body:{to:val('me-to'),subject:val('me-subject'),message:val('me-message')}});closeModal();toast('Meeting email sent');};
}
async function renderAudit(){const c=document.querySelector('#content');c.innerHTML=`<div class="page-head"><div><h2>Task & Audit History</h2><p>Search the last 3 months of task, project, file and operational history.</p></div></div><form id="audit-search" class="toolbar" style="margin-bottom:14px"><input id="audit-q" placeholder="Search actor, action, task, file, entity"><button class="primary-btn">Search</button><button class="ghost-btn" type="button" id="audit-clear">Clear</button></form><div id="audit-results"><div class="card">Enter a search or click Search to view recent activity.</div></div>`;const run=async()=>{const q=val('audit-q');const d=await api(`${state.viewAs==='trainee'?'/api/audit?scope=trainee&':'/api/audit?'}q=${encodeURIComponent(q)}`);document.querySelector('#audit-results').innerHTML=`<div class="table-wrap"><table><thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Type</th><th>Entity</th><th>Details</th></tr></thead><tbody>${d.logs.map(l=>`<tr><td>${dateTime(l.created_at)}</td><td>${esc(l.actor_name||'System')}<br><small>${esc(l.actor_email||'')}</small></td><td>${esc(l.action)}</td><td>${esc(l.entity_type)}</td><td>${esc(l.entity_id||'”')}</td><td><small>${esc(l.metadata_json||'')}</small></td></tr>`).join('')||'<tr><td colspan="6">No matches.</td></tr>'}</tbody></table></div>`;};document.querySelector('#audit-search').onsubmit=e=>{e.preventDefault();run();};document.querySelector('#audit-clear').onclick=()=>{document.querySelector('#audit-q').value='';run();};await run();}

async function renderVault(){
  const d=await api('/api/vault'),c=document.querySelector('#content');

  c.innerHTML=`<div class="page-head">
    <div>
      <h2>Passwords</h2>
      <p>Encrypted credentials available only to Admins and Jaden. Every reveal and edit is audited.</p>
    </div>

    <button class="primary-btn" id="new-vault">+ Credential</button>
  </div>

  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th>Platform</th>
          <th>Username</th>
          <th>Notes</th>
          <th>Updated</th>
          <th>Actions</th>
        </tr>
      </thead>

      <tbody>
        ${d.entries.map(v=>`
          <tr>
            <td><strong>${esc(v.platform_name)}</strong></td>

            <td>
              ${esc(v.username)}
            </td>

            <td>
              ${esc(v.notes||'')}
            </td>

            <td>
              ${dateTime(v.updated_at)}
            </td>

            <td>
              <div class="actions">
                <button
                  class="secondary-btn reveal-vault"
                  data-id="${v.id}"
                >Reveal</button>

                <button
                  class="ghost-btn edit-vault"
                  data-id="${v.id}"
                >Edit</button>
              </div>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  </div>`;

  document.querySelector('#new-vault').onclick=()=>openVaultModal();

  document.querySelectorAll('.reveal-vault').forEach(b=>{
    b.onclick=async()=>{
      const r=await api(
        `/api/vault/${b.dataset.id}/reveal`,
        {
          method:'POST',
          body:{}
        }
      );

      modal(
        'Password revealed',
        `<div class="field">
          <input value="${escAttr(r.password)}" readonly>
        </div>`
      );
    };
  });

  document.querySelectorAll('.edit-vault').forEach(b=>{
    b.onclick=()=>openVaultModal(
      d.entries.find(x=>x.id===b.dataset.id)
    );
  });
}

function openVaultModal(v=null){
  modal(
    v?'Edit credential':'Add credential',
    `<form id="vault-form">

      <div class="field">
        <label>Platform</label>
        <input
          id="v-platform"
          value="${escAttr(v?.platform_name||'')}"
          required
        >
      </div>

      <div class="grid cols-2">

        <div class="field">
          <label>Username</label>
          <input
            id="v-user"
            value="${escAttr(v?.username||'')}"
            required
          >
        </div>

        <div class="field">
          <label>${v?'New password (optional)':'Password'}</label>
          <input
            id="v-pass"
            type="password"
            ${v?'':'required'}
          >
        </div>

      </div>

      <div class="field">
        <label>Notes</label>
        <textarea id="v-notes">${esc(v?.notes||'')}</textarea>
      </div>

      <button class="primary-btn full">
        Save encrypted credential
      </button>

    </form>`
  );

  document.querySelector('#vault-form').onsubmit=async e=>{
    e.preventDefault();

    const b={
      platformName:val('v-platform'),
      username:val('v-user'),
      password:val('v-pass'),
      notes:val('v-notes')
    };

    if(v){
      await api(
        `/api/vault/${v.id}`,
        {
          method:'PATCH',
          body:b
        }
      );
    }else{
      await api(
        '/api/vault',
        {
          method:'POST',
          body:b
        }
      );
    }

    closeModal();
    renderVault();
  };
}
async function renderAccess(){
  const d=await api('/api/admin/access');
  const c=document.querySelector('#content');

  const hubLabel={
    affiliate:'Affiliates',
    highlight_editors:'Highlight Editors',
    player_management:'Player Management',
    closers:'Closers',
    creatives:'Creatives',
    administration:'Administration',
    recruitment:'Recruitment'
  };

  const renderHubAccess=(u)=>{
    const items=Array.isArray(u.hub_access)?u.hub_access:[];

    if(!items.length){
      return '<span class="muted">None</span>';
    }

    return `
      <div class="hub-access-list">
        ${items.map(x=>`
          <span class="badge gray">
            ${esc(hubLabel[x]||x)}
          </span>
        `).join('')}
      </div>
    `;
  };

  c.innerHTML=`
    <div class="page-head">
      <div>
        <h2>Email access</h2>
        <p>Create and remove role-based login access.</p>
      </div>
      ${d.canManageAccounts?`<button class="primary-btn" id="new-access">+ Add email</button>`:''}
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Role</th>
            <th>Hub Access</th>
            <th>Status</th>
            <th>Last seen</th>
            <th>Actions</th>
          </tr>
        </thead>

        <tbody>
          ${d.users.map(u=>`
            <tr>
              <td>${esc(u.display_name)}</td>
              <td>${esc(u.email)}</td>
              <td>${esc(roleLabel(u.role))}</td>

              <td>
                ${renderHubAccess(u)}
              </td>

              <td>
                ${
                  u.active
                    ?'<span class="badge good">Active</span>'
                    :'<span class="badge danger">Removed</span>'
                }
              </td>

              <td>${dateTime(u.last_seen_at)}</td>

              <td>
                <div class="actions">
                  <button
                    class="secondary-btn edit-access"
                    data-id="${u.id}"
                  >
                    ${d.canManageAccounts?'Edit':'Assign workspaces'}
                  </button>

                  ${
                    d.canManageAccounts&&u.active&&u.id!==state.bootstrap.user.id
                      ?`
                        <button
                          class="secondary-btn reset-access-password"
                          data-id="${u.id}"
                        >
                          Reset
                        </button>

                        <button
                          class="danger-btn remove-access"
                          data-id="${u.id}"
                        >
                          Remove
                        </button>
                      `
                      :''
                  }
                </div>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;

  document.querySelector('#new-access')?.addEventListener('click',()=>openAccessModal());

  document.querySelectorAll('.edit-access').forEach(b=>
    b.onclick=()=>openAccessModal(
      d.users.find(x=>x.id===b.dataset.id),
      !d.canManageAccounts
    )
  );

  document.querySelectorAll('.reset-access-password').forEach(b=>
    b.onclick=async()=>{
      const target=d.users.find(x=>x.id===b.dataset.id);

      if(!target)return;

      if(confirm(
        `Reset the password for ${target.display_name || target.email}?

` +
        'They will be signed out and can log in using the temporary password. ' +
        'They will then be required to create a new password.'
      )){
        const result=await api(
          `/api/admin/access/${b.dataset.id}/reset-password`,
          {method:'POST'}
        );

        alert(
          result.message ||
          'Password reset enabled. They can now use the temporary password.'
        );

        renderAccess();
      }
    }
  );

  document.querySelectorAll('.remove-access').forEach(b=>
    b.onclick=async()=>{
      if(confirm('Remove this login access? Historical work stays preserved.')){
        await api(`/api/admin/access/${b.dataset.id}`,{
          method:'DELETE'
        });
        renderAccess();
      }
    }
  );
}

function openAccessModal(u=null,workspaceOnly=false){

  const currentHubAccess = Array.isArray(u?.hub_access)
    ? u.hub_access
    : [];

  const hasHub = workspace =>
    currentHubAccess.includes(workspace);

  modal(
    u ? 'Edit access' : 'Add email access',
    `
      <form id="access-form">

        ${workspaceOnly?`<p class="muted">Choose which Hub workspaces ${esc(u?.display_name||u?.email||'this staff member')} can enter.</p>`:`

        <div class="field">
          <label>Name</label>
          <input id="a-name" value="${escAttr(u?.display_name || '')}" required>
        </div>

        <div class="field">
          <label>Email</label>
          <input
            id="a-email"
            type="email"
            value="${escAttr(u?.email || '')}"
            ${u ? 'disabled' : ''}
            required
          >
        </div>

        <div class="field">
          <label>Role</label>
          <select id="a-role">
            ${['admin','client','staff','trainee'].map(r => `
              <option value="${r}" ${u?.role === r ? 'selected' : ''}>
                ${roleLabel(r)}
              </option>
            `).join('')}
          </select>
        </div>

        ${
          u
            ? `
              <label class="check-item">
                <input
                  id="a-active"
                  type="checkbox"
                  ${u.active ? 'checked' : ''}
                >
                Login access active
              </label>
            `
            : ''
        }
        `}

        <div style="margin-top:20px;padding-top:18px;border-top:1px solid #26302e">

          <div style="margin-bottom:12px">
            <strong>Hub Access</strong>
            <div class="muted" style="margin-top:4px">
              Choose which Futxperform workspaces this email can access.
            </div>
          </div>

          <div style="display:grid;gap:9px">

            <label class="check-item">
              <input
                id="hub-affiliate"
                type="checkbox"
                ${hasHub('affiliate') ? 'checked' : ''}
              >
              Affiliates
            </label>

            <label class="check-item">
              <input
                id="hub-highlight-editors"
                type="checkbox"
                ${
                  hasHub('highlight_editors') || hasHub('affiliate')
                    ? 'checked'
                    : ''
                }
              >
              Highlight Editors
            </label>

            <label class="check-item">
              <input id="hub-player-management" type="checkbox" ${hasHub('player_management') ? 'checked' : ''}>
              Player Management
            </label>

            <label class="check-item">
              <input id="hub-closers" type="checkbox" ${hasHub('closers') ? 'checked' : ''}>
              Closers
            </label>

            <label class="check-item">
              <input id="hub-creatives" type="checkbox" ${hasHub('creatives') ? 'checked' : ''}>
              Creatives
            </label>

            <label class="check-item">
              <input id="hub-administration" type="checkbox" ${hasHub('administration') ? 'checked' : ''}>
              Administration
            </label>

            <label class="check-item">
              <input id="hub-recruitment" type="checkbox" ${hasHub('recruitment') ? 'checked' : ''}>
              Recruitment
            </label>

          </div>

        </div>

        <button class="primary-btn full" style="margin-top:18px">
          Save
        </button>

      </form>
    `
  );

  document.querySelector('#access-form').onsubmit = async e => {
    e.preventDefault();

    let userId = u?.id;

    if(!workspaceOnly){
      const accessBody = {
        displayName: val('a-name'),
        role: val('a-role'),
        ...(u
          ? {active:document.querySelector('#a-active').checked}
          : {email:val('a-email')}
        )
      };

      if(u){
        await api(`/api/admin/access/${u.id}`,{method:'PATCH',body:accessBody});
      }else{
        const created = await api('/api/admin/access',{method:'POST',body:accessBody});
        userId = created.id;
      }
    }

    const workspaces=[];

    if(document.querySelector('#hub-affiliate').checked)
      workspaces.push('affiliate');

    if(document.querySelector('#hub-highlight-editors').checked)
      workspaces.push('highlight_editors');

    if(document.querySelector('#hub-player-management').checked)
      workspaces.push('player_management');

    if(document.querySelector('#hub-closers').checked)
      workspaces.push('closers');

    if(document.querySelector('#hub-creatives').checked)
      workspaces.push('creatives');

    if(document.querySelector('#hub-administration').checked)
      workspaces.push('administration');

    if(document.querySelector('#hub-recruitment').checked)
      workspaces.push('recruitment');

    await api('/api/admin/hub-access',{
      method:'POST',
      body:{
        userId,
        workspaces
      }
    });

    closeModal();
    renderAccess();
  };
}


async function renderMaintenance(){

  const [d,g]=await Promise.all([
    api('/api/admin/maintenance'),
    api('/api/google/status')
  ]);

  const c=document.querySelector('#content');

  c.innerHTML=`
    <div class="page-head">
      <div>
        <h2>Maintenance</h2>
        <p>Integrations, retention and storage readiness.</p>
      </div>
    </div>

    <div class="grid cols-4">
      ${Object.entries(d.integrations).map(([k,v])=>`
        <div class="card">
          <h3>${esc(k)}</h3>
          ${
            v
              ? '<span class="badge good">Configured / available</span>'
              : '<span class="badge warn">Needs setup</span>'
          }
        </div>
      `).join('')}
    </div>

    <div class="grid cols-2" style="margin-top:16px">

      <div class="card">
        <h3>Google account</h3>

        <p>
          ${g.connected ? 'Connected to' : 'Ready to connect'}
          <strong>${esc(g.account)}</strong>.
        </p>

        ${
          g.connected
            ? '<span class="badge good">Connected</span>'
            : '<button class="primary-btn" id="connect-google">Connect Google</button>'
        }
      </div>

      <div class="card">
        <h3>Retention</h3>

        ${Object.entries(d.retention).map(([k,v])=>`
          <div class="list-item">
            <strong>${esc(k)}</strong>
            <span>${esc(v)}</span>
          </div>
        `).join('')}
      </div>

    </div>

    <div class="card" style="margin-top:16px">
      <h3>Record counts</h3>

      <div class="grid cols-4">
        ${Object.entries(d.counts).map(([k,v])=>`
          <div class="metric">
            <div class="label">${esc(k.replaceAll('_',' '))}</div>
            <div class="number">${v}</div>
          </div>
        `).join('')}
      </div>
    </div>
  `;

  document
    .querySelector('#connect-google')
    ?.addEventListener('click',connectGoogle);
}

function ensureMessengerStyles(){
  if(document.querySelector('#fxp-messenger-styles'))return;

  document.head.insertAdjacentHTML(
    'beforeend',
    `<style id="fxp-messenger-styles">

      .fxp-chat-launcher{
        position:static;

        width:38px;
        height:38px;

        border:1px solid #d4a62a;
        border-radius:9px;

        background:#d4a62a;
        color:#050505;

        display:flex;
        align-items:center;
        justify-content:center;

        cursor:pointer;

        z-index:9998;

        box-shadow:none;

        transition:
          transform .15s ease,
          box-shadow .15s ease;
      }

      .fxp-chat-launcher:hover{
        transform:translateY(-2px);

        box-shadow:
          0 16px 38px rgba(0,0,0,.58);
      }

      .fxp-chat-launcher svg{
        width:25px;
        height:25px;
        fill:currentColor;
      }

      .fxp-chat-panel{
        position:fixed;

        right:24px;
        bottom:24px;

        width:370px;
        height:540px;

        background:#080b0c;

        border:1px solid #293237;
        border-top:3px solid #d4a62a;

        border-radius:16px;

        overflow:hidden;

        z-index:9999;

        box-shadow:
          0 22px 60px rgba(0,0,0,.65);

        display:flex;
        flex-direction:column;
      }

      .fxp-chat-panel[hidden]{
        display:none;
      }

      .fxp-chat-panel.minimized{height:66px;}
      .fxp-chat-panel.minimized .fxp-chat-body,
      .fxp-chat-panel.minimized #fxp-chat-compose-wrap{display:none;}

      .fxp-chat-head{
        min-height:66px;

        padding:
          0 14px
          0 16px;

        display:flex;
        align-items:center;
        justify-content:space-between;

        border-bottom:
          1px solid #20282c;

        background:#0b0f10;
      }

      .fxp-chat-head-main{
        display:flex;
        align-items:center;
        gap:10px;
        min-width:0;
      }

      .fxp-chat-head-title{
        min-width:0;
      }

      .fxp-chat-head strong{
        display:block;

        font-size:16px;

        white-space:nowrap;
        overflow:hidden;
        text-overflow:ellipsis;
      }

      .fxp-chat-head small{
        display:block;

        margin-top:2px;

        color:#8f9ca2;
      }

      .fxp-chat-head-actions{
        display:flex;
        align-items:center;
        gap:6px;
      }

      .fxp-chat-icon-btn{
        width:34px;
        height:34px;

        padding:0;

        border:
          1px solid #2b3539;

        border-radius:8px;

        background:#101517;

        color:#dce2e5;

        font-size:16px;
        font-weight:400;

        display:inline-flex;
        align-items:center;
        justify-content:center;

        cursor:pointer;
      }

      .fxp-chat-icon-btn:hover{
        border-color:#d4a62a;
      }

      .fxp-chat-body{
        flex:1;

        min-height:0;

        overflow:auto;

        background:#080b0c;
      }

      .fxp-chat-loading,
      .fxp-chat-empty{
        padding:22px;

        color:#8f9ca2;

        text-align:center;
      }

      .fxp-chat-users{
        display:flex;
        flex-direction:column;
      }

      .fxp-chat-user{
        width:100%;

        padding:13px 16px;

        border:0;
        border-bottom:
          1px solid #171f22;

        background:transparent;

        color:#e7ecee;

        display:flex;
        align-items:center;

        gap:12px;

        text-align:left;

        cursor:pointer;
      }

      .fxp-chat-user:hover{
        background:#111719;
      }

      .fxp-chat-avatar{
        width:40px;
        height:40px;

        border-radius:50%;

        background:#1a2226;

        border:
          1px solid #303a3f;

        display:flex;
        align-items:center;
        justify-content:center;

        font-weight:600;

        flex:0 0 auto;
      }

      .fxp-chat-user-info{
        flex:1;
        min-width:0;
      }

      .fxp-chat-user-info strong{
        display:block;

        overflow:hidden;
        text-overflow:ellipsis;
        white-space:nowrap;
      }

      .fxp-chat-user-info small{
        display:block;

        margin-top:3px;

        color:#849198;
      }

      .fxp-chat-status{
        width:9px;
        height:9px;

        border-radius:50%;

        flex:0 0 auto;

        background:#667176;
      }

      .fxp-chat-status.online{
        background:#45c987;
      }

      .fxp-chat-messages{
        padding:14px;

        display:flex;
        flex-direction:column;

        gap:9px;
      }

      .fxp-chat-message{
        display:flex;
      }

      .fxp-chat-message.mine{
        justify-content:flex-end;
      }

      .fxp-chat-bubble{
        max-width:78%;

        padding:9px 11px;

        border-radius:13px;

        background:#151c1f;

        border:
          1px solid #253035;

        color:#e8edef;

        white-space:pre-wrap;
        word-break:break-word;
      }

      .fxp-chat-message.mine .fxp-chat-bubble{
        background:#d4a62a;

        color:#070707;

        border-color:#d4a62a;
      }

      .fxp-chat-bubble small{
        display:block;

        margin-top:5px;

        font-size:10px;

        opacity:.68;
      }

      .fxp-chat-compose{
        display:flex;

        gap:8px;

        padding:11px;

        border-top:
          1px solid #20282c;

        background:#0b0f10;
      }

      .fxp-chat-compose input{
        flex:1;

        min-width:0;

        height:40px;

        border:
          1px solid #30393d;

        border-radius:10px;

        background:#080b0c;

        color:#eef2f3;

        padding:
          0 11px;
      }

      .fxp-chat-send{
        height:40px;

        padding:
          0 15px;

        border:0;

        border-radius:10px;

        background:#d4a62a;

        color:#050505;

        font-weight:600;

        cursor:pointer;
      }

      @media(max-width:600px){

        .fxp-chat-panel{
          right:10px;
          bottom:10px;

          width:
            calc(100vw - 20px);

          height:
            min(70vh,560px);
        }

        .fxp-chat-launcher{
          right:16px;
          bottom:16px;
        }

      }

    </style>`
  );
}


function destroyMessengerChat(){

  try{
    messengerState.socket?.close();
  }catch{}

  messengerState.socket=null;

  messengerState.open=false;

  messengerState.userId=null;

  messengerState.userName='';

  document.querySelector(
    '#fxp-chat-launcher'
  )?.remove();

  document.querySelector(
    '#fxp-chat-panel'
  )?.remove();
}


function messengerSocketUrl(userId){

  const protocol=
    location.protocol==='https:'
      ?'wss:'
      :'ws:';

  return `${protocol}//${location.host}/api/chat/dm/${encodeURIComponent(userId)}/ws`;
}


async function renderMessengerChat(){

  if(!state.bootstrap?.user){
    return;
  }

  ensureMessengerStyles();
  ensureMessengerBubbleFix();

  const wasOpen=
    messengerState.open;

  const selectedUser=
    messengerState.userId;

  const selectedName=
    messengerState.userName;

  const selectedOnline=
    messengerState.userOnline;


  document.querySelector(
    '#fxp-chat-launcher'
  )?.remove();

  document.querySelector(
    '#fxp-chat-panel'
  )?.remove();


  document.body.insertAdjacentHTML(
    'beforeend',
    `
      <button
        id="fxp-chat-launcher"
        class="fxp-chat-launcher"
        type="button"
        title="Messages"
        aria-label="Open messages"
      >

        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2.5 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm5.5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm5.5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z"
          />
        </svg>

      </button>


      <section
        id="fxp-chat-panel"
        class="fxp-chat-panel"
        hidden
      >

        <div
          id="fxp-chat-head"
          class="fxp-chat-head"
        ></div>

        <div
          id="fxp-chat-body"
          class="fxp-chat-body"
        ></div>

        <div
          id="fxp-chat-compose-wrap"
        ></div>

      </section>
    `
  );

  document.querySelector('.topbar-actions')?.prepend(
    document.querySelector('#fxp-chat-launcher')
  );


  const launcher=
    document.querySelector(
      '#fxp-chat-launcher'
    );

  const panel=
    document.querySelector(
      '#fxp-chat-panel'
    );


  launcher.onclick=async()=>{

    messengerState.open=true;

    panel.hidden=false;

    launcher.hidden=true;


    if(messengerState.userId){

      await openMessengerConversation(
        messengerState.userId,
        messengerState.userName,
        messengerState.userOnline
      );

    }else{

      await showMessengerUsers();

    }

  };


  if(wasOpen){

    messengerState.open=true;

    messengerState.userId=
      selectedUser;

    messengerState.userName=
      selectedName;

    messengerState.userOnline=
      selectedOnline;

    panel.hidden=false;

    launcher.hidden=true;


    if(selectedUser){

      await openMessengerConversation(
        selectedUser,
        selectedName,
        selectedOnline
      );

    }else{

      await showMessengerUsers();

    }

  }

}


function messengerClose(){

  messengerState.open=false;

  messengerState.userId=null;

  messengerState.userName='';
  messengerState.userOnline=false;


  try{
    messengerState.socket?.close();
  }catch{}


  messengerState.socket=null;


  const panel=
    document.querySelector(
      '#fxp-chat-panel'
    );

  const launcher=
    document.querySelector(
      '#fxp-chat-launcher'
    );


  if(panel){
    panel.hidden=true;
  }

  if(launcher){
    launcher.hidden=false;
  }

}

function messengerMinimize(){
  const panel=document.querySelector('#fxp-chat-panel');
  if(!panel)return;
  panel.classList.toggle('minimized');
  const button=panel.querySelector('#fxp-chat-minimize');
  if(button)button.textContent=panel.classList.contains('minimized')?'□':'−';
}


async function showMessengerUsers(){

  messengerState.userId=null;

  messengerState.userName='';
  messengerState.userOnline=false;


  try{
    messengerState.socket?.close();
  }catch{}


  messengerState.socket=null;


  const head=
    document.querySelector(
      '#fxp-chat-head'
    );

  const body=
    document.querySelector(
      '#fxp-chat-body'
    );

  const compose=
    document.querySelector(
      '#fxp-chat-compose-wrap'
    );


  if(
    !head ||
    !body ||
    !compose
  ){
    return;
  }


  head.innerHTML=`
    <div class="fxp-chat-head-main">

      <div class="fxp-chat-head-title">
        <strong>Messages</strong>
        <small>Futxperform team</small>
      </div>

    </div>

    <div class="fxp-chat-head-actions">

      <button id="fxp-chat-minimize" class="fxp-chat-icon-btn" type="button" title="Minimize" aria-label="Minimize">−</button>

      <button
        id="fxp-chat-close"
        class="fxp-chat-icon-btn"
        type="button"
        title="Close"
        aria-label="Close"
      >X</button>

    </div>
  `;


  compose.innerHTML='';


  body.innerHTML=
    '<div class="fxp-chat-loading">Loading team...</div>';


  document.querySelector(
    '#fxp-chat-minimize'
  ).onclick=messengerMinimize;

  document.querySelector(
    '#fxp-chat-close'
  ).onclick=
    messengerClose;


  try{

    const result=
      await api(
        '/api/chat/users'
      );


    body.innerHTML=`
      <div class="fxp-chat-users">

        ${(result.users||[]).map(u=>`

          <button
            class="fxp-chat-user"
            type="button"

            data-user-id="${escAttr(u.id)}"
            data-user-name="${escAttr(u.display_name)}"
            data-user-online="${u.availability_status==='available'}"
          >

            <div class="fxp-chat-avatar">
              ${esc((u.display_name||'?').charAt(0).toUpperCase())}
            </div>

            <div class="fxp-chat-user-info">

              <strong>
                ${esc(u.display_name)}
              </strong>

              <small>
                ${esc(roleLabel(u.role))}
              </small>

            </div>


            <span
              class="fxp-chat-status ${u.availability_status==='available'?'online':''}"

              title="${u.availability_status==='available'?'Available':'Offline'}"
            ></span>

          </button>

        `).join('')||

        '<div class="fxp-chat-empty">No other active users.</div>'}

      </div>
    `;


    document.querySelectorAll(
      '.fxp-chat-user'
    ).forEach(b=>{

      b.onclick=()=>openMessengerConversation(
        b.dataset.userId,
        b.dataset.userName,
        b.dataset.userOnline==='true'
      );

    });


  }catch(err){

    body.innerHTML=`
      <div class="fxp-chat-empty">
        ${esc(err.message)}
      </div>
    `;

  }

}


async function loadMessengerMessages(){

  if(!messengerState.userId){
    return;
  }


  const body=
    document.querySelector(
      '#fxp-chat-body'
    );


  if(!body){
    return;
  }


  const result=
    await api(
      `/api/chat/dm/${encodeURIComponent(messengerState.userId)}/messages`
    );


  const messages=
    result.messages||[];


  body.innerHTML=`
    <div class="fxp-chat-messages">

      ${messages.map(m=>{

        const mine=
          m.sender_user_id===
          state.bootstrap.user.id;


        return `
          <div
            class="fxp-chat-message ${mine?'mine':''}"
          >

            <div class="fxp-chat-bubble">

              ${esc(m.body)}

              <small>

                ${mine
                  ?'You'
                  :esc(
                    m.display_name||
                    'Team member'
                  )
                }

                ·

                ${dateTime(m.created_at)}

              </small>

            </div>

          </div>
        `;

      }).join('')||

      '<div class="fxp-chat-empty">No messages yet. Start the conversation.</div>'}

    </div>
  `;


  body.scrollTop=
    body.scrollHeight;
}


function connectMessengerSocket(){

  try{
    messengerState.socket?.close();
  }catch{}


  messengerState.socket=null;


  if(!messengerState.userId){
    return;
  }


  try{

    const ws=
      new WebSocket(
        messengerSocketUrl(
          messengerState.userId
        )
      );


    messengerState.socket=ws;


    ws.onmessage=()=>{

      loadMessengerMessages()
        .catch(()=>{});

    };


    ws.onerror=()=>{};


    ws.onclose=()=>{

      if(
        messengerState.socket===
        ws
      ){
        messengerState.socket=null;
      }

    };


  }catch{}

}


async function openMessengerConversation(
  userId,
  userName,
  userOnline=false
){

  messengerState.userId=
    userId;

  messengerState.userName=
    userName||
    'Team member';

  messengerState.userOnline=
    Boolean(userOnline);


  const head=
    document.querySelector(
      '#fxp-chat-head'
    );

  const body=
    document.querySelector(
      '#fxp-chat-body'
    );

  const compose=
    document.querySelector(
      '#fxp-chat-compose-wrap'
    );


  if(
    !head ||
    !body ||
    !compose
  ){
    return;
  }


  head.innerHTML=`

    <div class="fxp-chat-head-main">

      <span
        class="fxp-chat-status ${messengerState.userOnline?'online':''}"
        title="${messengerState.userOnline?'Online':'Offline'}"
        aria-label="${messengerState.userOnline?'Online':'Offline'}"
      ></span>

      <div class="fxp-chat-head-title">

        <strong>
          ${esc(messengerState.userName)}
        </strong>

      </div>

    </div>


    <div class="fxp-chat-head-actions">

      <button id="fxp-chat-minimize" class="fxp-chat-icon-btn" type="button" title="Minimize" aria-label="Minimize">−</button>

      <button
        id="fxp-chat-close"
        class="fxp-chat-icon-btn"
        type="button"
        title="Close"
        aria-label="Close"
      >X</button>

    </div>
  `;


  body.innerHTML=
    '<div class="fxp-chat-loading">Loading conversation...</div>';


  compose.innerHTML=`

    <form
      id="fxp-chat-form"
      class="fxp-chat-compose"
    >

      <input
        id="fxp-chat-input"
        autocomplete="off"
        maxlength="2000"
        placeholder="Type a message..."
        required
      >

      <button
        class="fxp-chat-send"
        type="submit"
      >
        Send
      </button>

    </form>
  `;


  document.querySelector(
    '#fxp-chat-minimize'
  ).onclick=messengerMinimize;

  document.querySelector(
    '#fxp-chat-close'
  ).onclick=
    messengerClose;


  await loadMessengerMessages();


  connectMessengerSocket();


  document.querySelector(
    '#fxp-chat-form'
  ).onsubmit=async e=>{

    e.preventDefault();


    const input=
      document.querySelector(
        '#fxp-chat-input'
      );


    const message=
      String(
        input?.value||
        ''
      ).trim();


    if(!message){
      return;
    }


    input.disabled=true;


    try{

      await api(
        `/api/chat/dm/${encodeURIComponent(messengerState.userId)}/messages`,
        {
          method:'POST',

          body:{
            body:message
          }
        }
      );


      if(input){
        input.value='';
      }


      await loadMessengerMessages();


      if(
        messengerState.socket?.readyState===
        WebSocket.OPEN
      ){

        messengerState.socket.send(
          JSON.stringify({
            type:'refresh',
            at:Date.now()
          })
        );

      }


    }catch(err){

      toast(
        err.message,
        'error'
      );


    }finally{

      if(input){

        input.disabled=false;

        input.focus();

      }

    }

  };


  document.querySelector(
    '#fxp-chat-input'
  )?.focus();

}

function modal(title,body,wide=false){closeModal();document.body.insertAdjacentHTML('beforeend',`<div class="modal-backdrop" id="modal-backdrop"><div class="modal ${wide?'modal-wide':''}"><div class="modal-head"><h3>${title}</h3><button class="modal-close" id="modal-close">X</button></div>${body}</div></div>`);document.querySelector('#modal-close').onclick=closeModal;document.querySelector('#modal-backdrop').onclick=e=>{if(e.target.id==='modal-backdrop')closeModal();};}
function closeModal(){document.querySelector('#modal-backdrop')?.remove();}
function meetingItem(m){return `<div class="list-item"><div><strong>${esc(m.first_name)} ${esc(m.last_name)}</strong><small>${dateTime(m.start_at)} ${esc(m.timezone||'')} ${esc((m.meeting_type||'').replaceAll('_',' '))}</small></div>${m.meet_url?`<a class="secondary-btn inline" href="${escAttr(m.meet_url)}" target="_blank">Meet</a>`:''}</div>`;}function taskItemCompact(t){return `<div class="list-item"><div><strong>${esc(t.title)}</strong><small>${esc(t.assignees||'Unassigned')}${t.due_at?` Due ${dateOnly(t.due_at)}`:''}<br><span class="timestamp">Updated ${dateTime(t.updated_at)}</span></small></div>${statusBadge(t.status)}</div>`;}
function fxpIcon(name){

  const icons={

    calendar:`
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="5" width="18" height="16" rx="2"/>
        <path d="M8 3v4M16 3v4M3 10h18"/>
      </svg>
    `,

    tasks:`
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m4 7 2 2 3-4"/>
        <path d="M11 7h9"/>
        <path d="m4 13 2 2 3-4"/>
        <path d="M11 13h9"/>
        <path d="m4 19 2 2 3-4"/>
        <path d="M11 19h9"/>
      </svg>
    `,

    waiting:`
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="9" cy="8" r="3"/>
        <path d="M3 20c.7-3.5 2.8-5.5 6-5.5s5.3 2 6 5.5"/>
        <circle cx="17" cy="6" r="2"/>
        <path d="M15 13c2.5 0 4.3 1.5 5 4"/>
      </svg>
    `,

    staff:`
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="8" cy="8" r="3"/>
        <circle cx="16" cy="8" r="3"/>
        <path d="M2 20c.7-3.5 2.8-5.5 6-5.5s5.3 2 6 5.5"/>
        <path d="M10 20c.5-3 2.4-4.8 6-4.8s5.5 1.8 6 4.8"/>
      </svg>
    `,

    clock:`
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9"/>
        <path d="M12 7v5l3 2"/>
      </svg>
    `,

    alert:`
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9"/>
        <path d="M12 7v6"/>
        <path d="M12 17h.01"/>
      </svg>
    `,

    checklist:`
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m4 7 2 2 3-4"/>
        <path d="M11 7h9"/>
        <path d="m4 13 2 2 3-4"/>
        <path d="M11 13h9"/>
        <path d="m4 19 2 2 3-4"/>
        <path d="M11 19h9"/>
      </svg>
    `
  };

  return `
    <span class="fxp-icon">
      ${icons[name] || ''}
    </span>
  `;
}
function roleLabel(role){return role==='client'?'Jaden':role.charAt(0).toUpperCase()+role.slice(1);}function presenceChip(s){const status=s.availability_status||s.availabilityStatus||s.presence_status||'offline';return `<span class="presence-chip ${status}"><span class="dot"></span>${statusText(status)}</span>`;}function statusText(s){return({available:'Available',dnd:'Do Not Disturb',meeting:'Meeting',break:'On Break',offline:'Offline'})[s]||s;}function statusBadge(s){const cls=['done','paid','signed','available','completed','active'].includes(s)?'good':['overdue','urgent','lost','cancelled','inactive'].includes(s)?'danger':['waiting_client','promised','follow_up','break','blocked'].includes(s)?'warn':'gray';const label=s==='waiting_client'?'waiting on Jaden':String(s||'”').replaceAll('_',' ');return `<span class="badge ${cls}">${esc(label)}</span>`;}function greeting(){const h=new Date().getHours();return h<12?'Good morning':h<18?'Good afternoon':'Good evening';}function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));}function escAttr(v){return esc(v).replaceAll('`','&#096;');}function dateTime(v){if(!v)return'”';const d=new Date(v);return Number.isNaN(d.getTime())?esc(v):d.toLocaleString([],{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});}function dateOnly(v){if(!v)return'”';const d=new Date(String(v).includes('T')?v:`${v}T12:00:00`);return Number.isNaN(d.getTime())?esc(v):d.toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'});}function timeOnly(v){if(!v)return'”';const d=new Date(v);return Number.isNaN(d.getTime())?'”':d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});}function timeShort(v){return timeOnly(v);}function localKey(d){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}function addDays(ds,n){const d=new Date(`${ds}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}function formatBytes(n){if(n<1024)return`${n} B`;if(n<1048576)return`${(n/1024).toFixed(1)} KB`;return`${(n/1048576).toFixed(1)} MB`;}function formatMinutes(n){const mins=Math.max(0,Number(n)||0),h=Math.floor(mins/60),m=Math.round(mins%60);return `${h}h ${m}m`;}
function resourceLinkButtons(url){if(!url)return'”';return `<div class="link-actions"><a class="ghost-btn inline" href="${escAttr(url)}" target="_blank" rel="noreferrer">Go</a><button class="ghost-btn copy-player-link" data-url="${escAttr(url)}" type="button">Copy</button></div>`;}
function bindCopyLinks(){document.querySelectorAll('.copy-player-link').forEach(b=>b.onclick=()=>copyText(b.dataset.url,'Link copied'));}
async function copyText(text,message='Copied'){try{await navigator.clipboard.writeText(text);toast(message);}catch{prompt('Copy this link:',text);}}
function val(id){return document.querySelector(`#${id}`)?.value??'';}function toast(msg,type=''){const root=document.querySelector('#toast-root'),el=document.createElement('div');el.className=`toast ${type}`;el.textContent=msg;root.appendChild(el);setTimeout(()=>el.remove(),3500);}
async function api(path,options={}){const init={method:options.method||'GET',credentials:'same-origin',headers:{}};if(options.body!==undefined){if(options.form)init.body=options.body;else{init.headers['content-type']='application/json';init.body=JSON.stringify(options.body);}}const res=await fetch(path,init);let d;try{d=await res.json();}catch{d={};}if(!res.ok)throw new Error(d.error||`Request failed (${res.status})`);return d;}
