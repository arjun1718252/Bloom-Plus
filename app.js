/* BloomMap+ (Green) — stable build (edited: reliable event wiring, subject/topic fixes, theme persistence) */

(function(){
  // ------- STORAGE KEYS / CONFIG -------
  const STORAGE = "bloommap_plus_state";
  const PROFILE = "bloommap_user_profile";
  const THEME_KEY = "bloommap_theme";
  const SECONDS_PER_SEED = 25*60;
  const GRID_DAYS = 31;
  const DEFAULT_STREAK = 11;

  // ------- storage helpers -------
  const load = () => { try{ return JSON.parse(localStorage.getItem(STORAGE)) }catch(e){} return null; };
  const save = s => localStorage.setItem(STORAGE, JSON.stringify(s));

  // ------- default state -------
  const defState = () => ({
    subjects:[
      {id:1,name:"Math",topics:["General"]},
      {id:2,name:"Machine Learning",topics:["General"]},
      {id:3,name:"DSA",topics:["General"]},
      {id:4,name:"Web Dev",topics:["General"]},
    ],
    lastSubjectId:4,
    sessions:[],
    seeds:600,
    month:new Date().getMonth(),
    streakInitialized:false,
    mapTiles:Array(GRID_DAYS).fill(false)
  });

  let state = load() || defState();

  // ------- Monthly rollover (keep history) -------
  const m = new Date().getMonth();
  if(state.month !== m){
    state.month = m;
    state.mapTiles = Array(GRID_DAYS).fill(false);
    state.streakInitialized = false;
    save(state);
  }

  // ------- Initialize default streak once -------
  if(!state.streakInitialized){
    for(let i=0;i<DEFAULT_STREAK;i++) state.mapTiles[i] = true;
    state.streakInitialized = true;
    save(state);
  }

  // ------- TILE STYLE REFRESH HELPERS -------
  // Clears inline styles that could block CSS variable theming.
  function refreshTileStyles(){
    try {
      document.querySelectorAll('.mapgrid-31 .tile').forEach(t => {
        // remove inline styles that override theme CSS variables
        t.style.background = '';
        t.style.color = '';
        t.style.boxShadow = '';
        t.style.border = '';
      });
    } catch(e){
      // swallow errors silently
    }
  }

  // ------- THEME FUNCTIONS -------
  // Available theme classes: 'theme-sky' (default) and 'theme-cherry'
  function applyTheme(themeClass){
    if(!themeClass) themeClass = 'theme-sky';
    // use document.documentElement to make CSS selectors like .theme-sky work consistently
    document.documentElement.classList.remove('theme-sky','theme-cherry','theme-green','theme-gold','theme-sunset','theme-ocean');
    document.documentElement.classList.add(themeClass);
    try { localStorage.setItem(THEME_KEY, themeClass); } catch(e){}
    // sync any theme switcher select on the page
    const sel = document.getElementById('themeSwitcher');
    if(sel) sel.value = themeClass;
    // ensure tiles apply CSS vars (clear inline overrides)
    refreshTileStyles();
  }

  function initTheme(){
    // default to sky if nothing saved
    let saved = null;
    try{ saved = localStorage.getItem(THEME_KEY); }catch(e){}
    if(!saved) {
      saved = 'theme-sky';
      try{ localStorage.setItem(THEME_KEY, saved); }catch(e){}
    }
    applyTheme(saved);
  }

  function changeTheme(themeClass){
    applyTheme(themeClass);
    // optional toast if UI available
    const t = document.getElementById('toastArea');
    if(t) {
      const tmp = document.createElement('div');
      tmp.className = 'toast show success';
      tmp.textContent = `Theme changed`;
      t.appendChild(tmp);
      setTimeout(()=> tmp.remove(), 1200);
    }
    // ensure tiles refreshed (extra call after toast)
    setTimeout(refreshTileStyles, 60);
  }

  // apply theme ASAP (so pages render with proper background quickly)
  initTheme();

  // ------- timer + UI -------
  let timer=null, running=false, seconds=0;
  let currentSubject = state.subjects[0]?.id || 1;
  let currentTopic = "General";

  const fmt = s=>{
    const h=String(Math.floor(s/3600)).padStart(2,'0');
    const m=String(Math.floor((s%3600)/60)).padStart(2,'0');
    const x=String(s%60).padStart(2,'0');
    return `${h}:${m}:${x}`;
  };

  // ===== FOCUS / FULLSCREEN HELPERS (ADDED ONLY) =====
  let _focusVisibilityHandler = null;

  function _enterFullscreenSafe() {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen) return el.requestFullscreen().catch(()=>{});
      if (el.webkitRequestFullscreen) return el.webkitRequestFullscreen().catch(()=>{});
      if (el.msRequestFullscreen) return el.msRequestFullscreen().catch(()=>{});
    } catch(e) {}
    return Promise.resolve();
  }

  function _exitFullscreenSafe() {
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement) {
        if (document.exitFullscreen) return document.exitFullscreen().catch(()=>{});
        if (document.webkitExitFullscreen) return document.webkitExitFullscreen().catch(()=>{});
        if (document.msExitFullscreen) return document.msExitFullscreen().catch(()=>{});
      }
    } catch(e) {}
    return Promise.resolve();
  }

  function _attachVisibilityHandler() {
    _detachVisibilityHandler();
    _focusVisibilityHandler = function() {
      if (document.hidden) {
        // Pause timer when user leaves the tab
        try { 
          running = false; 
          clearInterval(timer);
          // update visuals if function exists
          if (typeof updateVisual === 'function') updateVisual();
        } catch(e){}
        try {
          const host = document.getElementById('toastArea');
          if(host){
            const tmp = document.createElement('div');
            tmp.className = 'toast show error';
            tmp.textContent = 'Timer paused because you switched tabs — stay focused 🌱';
            host.appendChild(tmp);
            setTimeout(()=> tmp.remove(), 1800);
          } else {
            // fallback console
            console.warn('Timer paused due to visibility change');
          }
        } catch(e){}
      }
    };
    document.addEventListener('visibilitychange', _focusVisibilityHandler);
  }

  function _detachVisibilityHandler() {
    if (_focusVisibilityHandler) {
      document.removeEventListener('visibilitychange', _focusVisibilityHandler);
      _focusVisibilityHandler = null;
    }
  }
  // ===== END ADDED HELPERS =====

  const awardTiles = n=>{
    let given=0;
    for(let i=0;i<GRID_DAYS && given<n;i++){
      if(!state.mapTiles[i]){ state.mapTiles[i]=true; given++; }
    }
    save(state);
  };

  const renderSeeds=()=>{
    const el=document.getElementById('seedsDisplay');
    if(el) el.textContent = state.seeds ?? 0;
  };

  const renderMap=()=>{
    const map=document.getElementById('mapGrid'); if(!map) return;
    map.innerHTML=''; let count=0;
    state.mapTiles.forEach(tile=>{
      const d=document.createElement('div');
      d.className = 'tile'+(tile?' bloom':'');
      d.innerHTML = tile ? "<span class='seed'>🌱</span>" : "";
      map.appendChild(d);
      if(tile) count++;
    });
    const mp=document.getElementById('mapProgress'); if(mp) mp.textContent = `${count} / ${GRID_DAYS} days bloomed`;
    // ensure tiles pick up CSS vars (clear any stray inline overrides)
    refreshTileStyles();
  };

  const renderHistory=()=>{
    const box=document.getElementById('sessionsList'); if(!box) return;
    if(!state.sessions.length){ box.innerHTML='<div class="small muted">No sessions yet</div>'; return; }
    box.innerHTML = state.sessions.slice().reverse().map(s=>`
      <div style="padding:6px 0;display:flex;justify-content:space-between;">
        <strong>${s.subject} → ${s.topic}</strong>
        <span>${Math.round(s.seconds/60)} min</span>
      </div>
    `).join('');
  };

  const updateVisual = ()=>{
    const p=(seconds%SECONDS_PER_SEED)/SECONDS_PER_SEED;
    // ring updates remain but CSS can hide these strokes if desired
    const ring=document.getElementById('ringProg');
    if(ring){ const circ=2*Math.PI*190; ring.style.strokeDashoffset = circ*(1-p); }
    const fill=document.getElementById('liquidFill');
    if(fill){ fill.style.transform = `translateY(${(1-p)*100}%)`; }
    const td=document.getElementById('timeDisplay'); if(td) td.textContent = fmt(seconds);
  };

  const tick=()=>{
    seconds++; updateVisual();
    if(seconds % SECONDS_PER_SEED === 0){
      state.seeds = (state.seeds || 0) + 1;
      awardTiles(1);
      save(state); renderSeeds(); renderMap();
    }
  };

  // subjects/topics
  const renderSubjectDropdown=()=>{
    const sel=document.getElementById('subjectSelect'); if(!sel) return;
    sel.innerHTML = state.subjects.map(s=>`<option value="${s.id}">${s.name}</option>`).join('');
    if(!state.subjects.find(s=>s.id===currentSubject)) currentSubject = state.subjects[0]?.id || 1;
    sel.value = currentSubject;
    sel.onchange = () => {
      currentSubject = Number(sel.value);
      renderTopicDropdown();
    };
  };

  const renderTopicDropdown=()=>{
    const sel=document.getElementById('topicSelect'); if(!sel) return;
    const sub=state.subjects.find(s=>s.id===currentSubject) || {topics:["General"]};
    if(!sub.topics.includes(currentTopic)) currentTopic = sub.topics[0] || "General";
    sel.innerHTML = sub.topics.map(t=>`<option>${t}</option>`).join('');
    sel.value = currentTopic;
    sel.onchange = () => { currentTopic = sel.value; };
  };

  // toast
  const toast=(msg,type='success')=>{
    const host=document.getElementById('toastArea'); if(!host) return alert(msg);
    const t=document.createElement('div'); t.className=`toast show ${type}`; t.textContent=msg; host.appendChild(t);
    setTimeout(()=>{ t.remove(); },1800);
  };

  // safe helpers to attach events only once
  const once = (id, ev, fn) => {
    const el = document.getElementById(id);
    if(!el) return;
    // remove any previous to avoid duplicate handlers
    el.removeEventListener(ev, fn);
    el.addEventListener(ev, fn);
  };

  // expose API
  window.BloomPlus = {
    /* theme (expose change) */
    changeTheme(themeClass){
      changeTheme(themeClass);
    },

    /* profile */
    setProfile(name){ localStorage.setItem(PROFILE, JSON.stringify({name})); },
    getProfile(){ try{ return JSON.parse(localStorage.getItem(PROFILE)) }catch(e){} return {}; },
    signOut(){ localStorage.removeItem(PROFILE); window.location.href='index.html'; },

    /* dashboard */
    initDashboard(){
      // ensure theme is applied (in case page loaded before app.js ran)
      initTheme();

      const u=this.getProfile(); const g=document.getElementById('greetText');
      if(u?.name && g) g.textContent = `Hey ${u.name} 👋`;

      // render initial UI
      renderSubjectDropdown(); renderTopicDropdown();
      renderSeeds(); renderMap(); renderHistory(); updateVisual();

      // Wire controls here to be robust (so external inline wiring isn't required)
      // Use once() to avoid duplicate handlers
      once('addSubjectBtn','click', ()=> {
        const name = prompt('New subject name:');
        if(!name) return;
        // make sure lastSubjectId exists
        state.lastSubjectId = state.lastSubjectId || (state.subjects.length ? Math.max(...state.subjects.map(s=>s.id)) : 0);
        const id = ++state.lastSubjectId;
        state.subjects.push({id, name, topics:['General']});
        save(state);
        currentSubject = id;
        currentTopic = 'General';
        renderSubjectDropdown();
        renderTopicDropdown();
        toast('Subject added ✅');
      });

      once('addTopicBtn','click', ()=> {
        const name = (prompt('New topic name:')||'').trim();
        if(!name) return;
        const sub = state.subjects.find(s=>s.id===currentSubject);
        if(!sub) return toast('No subject selected','error');
        if(!sub.topics.map(t=>t.toLowerCase()).includes(name.toLowerCase())) sub.topics.push(name);
        currentTopic = name;
        save(state);
        renderTopicDropdown();
        toast('Topic added ✅');
      });

      // Timer controls
      once('startTimer','click', ()=> {
        if(!running){
          running=true;
          timer=setInterval(tick,1000);
          updateVisual();
          // === NEW: enter fullscreen + attach visibility handler ===
          _enterFullscreenSafe().then(()=>{/* ignore errors */});
          _attachVisibilityHandler();
        }
      });
      once('pauseTimer','click', ()=> {
        running=false; clearInterval(timer); updateVisual();
        // === NEW: exit fullscreen + detach handler ===
        _exitFullscreenSafe().then(()=>{/* ignore errors */});
        _detachVisibilityHandler();
      });
      once('resetTimer','click', ()=> {
        running=false; clearInterval(timer); seconds=0; updateVisual();
        // === NEW: exit fullscreen + detach handler ===
        _exitFullscreenSafe().then(()=>{/* ignore errors */});
        _detachVisibilityHandler();
      });
      once('saveSession','click', ()=> {
        if(seconds<60){ toast('Track at least 1 minute to save','error'); return; }
        const sub = state.subjects.find(s=>s.id===currentSubject) || {name:'Unknown',topics:['General']};
        state.sessions.push({subject:sub.name, topic:currentTopic, seconds, date:Date.now()});
        const earned = Math.floor(seconds/SECONDS_PER_SEED);
        state.seeds = (state.seeds || 0) + earned;
        awardTiles(earned);
        save(state);
        running=false; clearInterval(timer); seconds=0; updateVisual();
        renderSeeds(); renderMap(); renderHistory(); toast('Session saved ✅');
        // === NEW: exit fullscreen + detach handler ===
        _exitFullscreenSafe().then(()=>{/* ignore errors */});
        _detachVisibilityHandler();
      });

      // Also ensure the selects reflect theme-readable styles
      const selSub = document.getElementById('subjectSelect');
      if(selSub) selSub.style.color = '#111';
      const selTop = document.getElementById('topicSelect');
      if(selTop) selTop.style.color = '#111';
    },

    startTimer(){ if(!running){ running=true; timer=setInterval(tick,1000); 
        // === NEW: enter fullscreen + attach visibility handler ===
        _enterFullscreenSafe().then(()=>{/* ignore errors */});
        _attachVisibilityHandler();
    } },
    pauseTimer(){ running=false; clearInterval(timer); 
      // === NEW: exit fullscreen + detach handler ===
      _exitFullscreenSafe().then(()=>{/* ignore errors */});
      _detachVisibilityHandler();
    },
    resetTimer(){ running=false; clearInterval(timer); seconds=0; updateVisual(); 
      // === NEW: exit fullscreen + detach handler ===
      _exitFullscreenSafe().then(()=>{/* ignore errors */});
      _detachVisibilityHandler();
    },
    saveSession(){ // fallback if someone calls directly
      if(seconds<60){ toast('Track at least 1 minute to save','error'); return; }
      const sub=state.subjects.find(s=>s.id===currentSubject) || {name:'Unknown',topics:['General']};
      state.sessions.push({subject:sub.name, topic:currentTopic, seconds, date:Date.now()});
      const earned=Math.floor(seconds/SECONDS_PER_SEED); state.seeds+=earned; awardTiles(earned);
      save(state); this.resetTimer(); renderSeeds(); renderMap(); renderHistory(); toast('Session saved ✅');
      // === NEW: exit fullscreen + detach handler ===
      _exitFullscreenSafe().then(()=>{/* ignore errors */});
      _detachVisibilityHandler();
    },
    addSubject(){ // fallback wrapper
      const name = prompt('New subject name:');
      if(!name) return;
      state.lastSubjectId = state.lastSubjectId || (state.subjects.length ? Math.max(...state.subjects.map(s=>s.id)) : 0);
      const id = ++state.lastSubjectId;
      state.subjects.push({id, name, topics:['General']});
      save(state);
      currentSubject = id; currentTopic='General';
      renderSubjectDropdown(); renderTopicDropdown(); toast('Subject added ✅');
    },
    addTopic(){ // fallback wrapper
      const name = (prompt('New topic name:')||'').trim();
      if(!name) return;
      const sub = state.subjects.find(s=>s.id===currentSubject);
      if(!sub) return toast('No subject selected','error');
      if(!sub.topics.map(t=>t.toLowerCase()).includes(name.toLowerCase())) sub.topics.push(name);
      currentTopic = name; save(state); renderTopicDropdown(); toast('Topic added ✅');
    },

    /* analytics */
    initAnalytics(){
      initTheme();
      const u=this.getProfile(); const w=document.getElementById('welcomeA');
      if(u?.name && w) w.textContent = `Hey ${u.name} 👋`;
      const totalEl = document.getElementById('totalSeedsA'); if(totalEl) totalEl.textContent = state.seeds || 0;

      const subTotals={};
      (state.sessions||[]).forEach(s=>{ subTotals[s.subject]=(subTotals[s.subject]||0)+s.seconds/60; });
      const labels=Object.keys(subTotals); const data=Object.values(subTotals);

      try{
        const pieFallback=document.getElementById('pieFallback');
        if(!data.length){ if(pieFallback) pieFallback.style.display='flex'; }
        // chart creation guarded by presence of canvas + Chart
        if(window.Chart && document.getElementById('pieChart')) {
          new Chart(document.getElementById('pieChart'), {
            type:'pie',
            data:{ labels: labels.length?labels:['No Data'], datasets:[{ data: labels.length?data:[1], backgroundColor:['#ffd34d','#a7ff83','#78ffd6','#fff59d','#ffec99']} ]},
            options:{ plugins:{legend:{display:labels.length>0}} }
          });
        }
        // line/chart area/bar - guarded similarly
        if(window.Chart && document.getElementById('lineChart')){
          const daily=Array(7).fill(0); const now=Date.now();
          (state.sessions||[]).forEach(s=>{ const d=Math.floor((now-s.date)/86400000); if(d>=0&&d<7) daily[6-d]+=s.seconds/60; });
          new Chart(document.getElementById('lineChart'),{type:'line',data:{labels:['D1','D1','D3','D4','D5','D6','Today'],datasets:[{data:daily,borderWidth:3,tension:.35}]},options:{responsive:true,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true}}}});
          const cum=[]; let sum=0; for(const v of daily){ sum+=v; cum.push(sum); }
          if(document.getElementById('areaChart')) new Chart(document.getElementById('areaChart'),{type:'line',data:{labels:['D1','D2','D3','D4','D5','D6','Today'],datasets:[{data:cum,fill:true,borderWidth:2,tension:.35}]},options:{responsive:true,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true}}}});
          if(document.getElementById('barChart')) new Chart(document.getElementById('barChart'),{type:'bar',data:{labels: labels.length?labels:['No Data'],datasets:[{data: labels.length?data:[0]}]},options:{responsive:true,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true}}}});
        }
      }catch(e){
        console.error('analytics render failed', e);
      }

      // wire theme switcher on analytics page if present
      const ts = document.getElementById('themeSwitcher');
      if(ts){
        const saved = localStorage.getItem(THEME_KEY) || 'theme-sky';
        ts.value = saved;
        ts.onchange = (e) => changeTheme(e.target.value);
      }
    },

    /* payment */
    initPayment(){
      initTheme();
      // show seeds
      const seedEl=document.getElementById('seedBalance'); if(seedEl) seedEl.textContent = state.seeds;

      const planSelect=document.getElementById('planSelect');
      const amountInput=document.getElementById('origAmount');
      if(planSelect && amountInput){
        planSelect.onchange = ()=> amountInput.value = planSelect.value;
      }

      const applyBtn = document.getElementById('applyDiscount');
      if(applyBtn){
        applyBtn.onclick = ()=> {
          const amt=Number(amountInput.value||0); if(amt<=0) return toast('Enter valid amount','error');
          const disc=Math.round(amt*0.20);
          if(state.seeds<disc){ toast('Not enough Bloom Seeds','error'); return; }
          state.seeds-=disc; save(state);
          const sb = document.getElementById('seedBalance');
          if(sb) sb.textContent = state.seeds;
          const order={original:amt,discount:disc,final:amt-disc};
          localStorage.setItem('bloommap_plus_order', JSON.stringify(order));
          const payInfo = document.getElementById('payInfo');
          if(payInfo) payInfo.textContent=`Discount applied ₹${disc} → Final ₹${amt-disc}`;
          toast('Discount applied ✅');
        };
      }

      const goOrderBtn = document.getElementById('goOrder');
      if(goOrderBtn){
        goOrderBtn.onclick=()=>{
          const amt=Number(amountInput.value||0);
          const existing = JSON.parse(localStorage.getItem('bloommap_plus_order')||'{}');
          if(!existing.original) localStorage.setItem('bloommap_plus_order', JSON.stringify({original:amt,discount:0,final:amt}));
          window.location.href='order.html';
        };
      }

      // theme switcher wiring for payment page too
      const ts = document.getElementById('themeSwitcher');
      if(ts){
        const saved = localStorage.getItem(THEME_KEY) || 'theme-sky';
        ts.value = saved;
        ts.onchange = (e) => changeTheme(e.target.value);
      }
    },

    initOrder(){
      initTheme();
      const box=document.getElementById('summaryBox');
      const ord=JSON.parse(localStorage.getItem('bloommap_plus_order')||'{}');
      if(!ord.original){ if(box) box.textContent='No order found.'; return; }
      if(box) box.innerHTML = `
        <div>Original: ₹${ord.original}</div>
        <div>Discount: ₹${ord.discount||0}</div>
        <div style="font-weight:700;margin-top:8px">Final Payable: ₹${ord.final}</div>
      `;
      const fake = document.getElementById('fakePay');
      if(fake){
        fake.onclick=()=>{
          toast('Payment successful (demo)','success');
          setTimeout(()=>window.location.href='dashboard.html',900);
        };
      }

      const ts = document.getElementById('themeSwitcher');
      if(ts){
        const saved = localStorage.getItem(THEME_KEY) || 'theme-sky';
        ts.value = saved;
        ts.onchange = (e) => changeTheme(e.target.value);
      }
    }
  };
})();
