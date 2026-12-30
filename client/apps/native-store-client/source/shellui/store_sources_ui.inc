R"KFCUI(<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>KFC Store — Sources</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{background:#090d18;color:#eef3ff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;min-height:100vh;padding:28px 36px 56px}
.wrap{max-width:980px;margin:0 auto}
header{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:24px;padding-bottom:18px;border-bottom:1px solid rgba(255,255,255,.1)}
.brand{display:flex;align-items:center;gap:14px}
.badge{width:48px;height:48px;border-radius:14px;background:linear-gradient(135deg,#0070d1,#00a8ff);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:20px;color:#fff;box-shadow:0 8px 24px rgba(0,112,209,.4)}
h1{font-size:26px;font-weight:700;letter-spacing:-.02em}
.sub{color:#8fa6cc;font-size:14px;margin-top:2px}
.pills{display:flex;gap:8px;flex-wrap:wrap}
.pill{padding:6px 12px;border-radius:999px;font-size:13px;font-weight:600;background:rgba(255,255,255,.08);color:#c7d8f5}
.pill.ok{background:rgba(24,196,112,.18);color:#5ef2a6}
.pill.warn{background:rgba(255,176,32,.18);color:#ffd166}
.banner{display:none;padding:14px 18px;border-radius:14px;margin-bottom:20px;font-size:15px;font-weight:600;line-height:1.4}
.banner.show{display:block}
.banner.info{background:rgba(0,140,255,.18);border:1px solid rgba(0,168,255,.4);color:#cde8ff}
.banner.ok{background:rgba(24,196,112,.18);border:1px solid rgba(56,232,140,.4);color:#c6ffe1}
.banner.warn{background:rgba(255,176,32,.18);border:1px solid rgba(255,190,64,.45);color:#ffe4a3}
.banner.err{background:rgba(255,75,92,.18);border:1px solid rgba(255,95,112,.45);color:#ffc7ce}
.panel{background:#111829;border:1px solid rgba(255,255,255,.09);border-radius:18px;padding:22px;margin-bottom:22px}
.panel h2{font-size:18px;margin-bottom:14px;display:flex;align-items:center;justify-content:space-between}
.grid{display:grid;grid-template-columns:1fr 1.4fr;gap:12px}
@media(max-width:720px){.grid{grid-template-columns:1fr}}
label{display:flex;flex-direction:column;gap:6px;font-size:13px;color:#9bb2d6;font-weight:600}
input{background:#090f1d;border:2px solid rgba(255,255,255,.14);border-radius:12px;padding:13px 15px;color:#fff;font-size:16px;outline:none}
input:focus{border-color:#00a8ff;background:#0c1528}
.row{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}
button{cursor:pointer;border:0;border-radius:12px;padding:12px 18px;font-size:15px;font-weight:700;transition:transform .08s,opacity .15s,background .15s}
button:focus{outline:3px solid #66ccff;outline-offset:2px}
button:active{transform:scale(.98)}
button:disabled{opacity:.5;cursor:default}
.btn-pri{background:#0078e7;color:#fff}
.btn-pri:hover{background:#158cff}
.btn-ok{background:#18a962;color:#fff}
.btn-ok:hover{background:#22c273}
.btn-soft{background:rgba(255,255,255,.1);color:#eef3ff}
.btn-soft:hover{background:rgba(255,255,255,.17)}
.btn-del{background:rgba(255,75,92,.18);color:#ff8f9b}
.btn-del:hover{background:rgba(255,75,92,.3)}
.cards{display:flex;flex-direction:column;gap:12px}
.card{background:#0c1222;border:2px solid rgba(255,255,255,.08);border-radius:15px;padding:16px 18px;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
.card.active{border-color:#00a8ff;background:linear-gradient(135deg,#0f1c38,#0c1428)}
.card-info{min-width:220px;flex:1}
.card-title{font-size:17px;font-weight:700;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.card-url{font-family:ui-monospace,Consolas,monospace;font-size:14px;color:#8cb4f5;margin-top:4px;word-break:break-all}
.card-meta{font-size:13px;color:#8ea3c7;margin-top:6px}
.tag{font-size:11px;font-weight:800;text-transform:uppercase;padding:3px 8px;border-radius:999px;background:#0078e7;color:#fff}
.tag.live{background:#18a962}
.tag.pending{background:#d98a00}
.empty{text-align:center;padding:32px 16px;color:#8ea3c7;font-size:15px}
.hint{color:#7f95ba;font-size:13px;margin-top:10px;line-height:1.45}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="brand">
      <div class="badge">K</div>
      <div>
        <h1>KFC Store Sources</h1>
        <div class="sub">Manage self-hosted PlayStation Store servers</div>
      </div>
    </div>
    <div class="pills" id="statusPills">
      <span class="pill" id="pillHook">Loading...</span>
      <span class="pill" id="pillCat">Catalog: --</span>
    </div>
  </header>

  <div id="banner" class="banner"></div>

  <section class="panel">
    <h2><span id="formTitle">Add New Source</span><button id="cancelEditBtn" class="btn-soft" style="display:none;padding:7px 12px;font-size:13px" type="button" onclick="cancelEdit()">Cancel Edit</button></h2>
    <div class="grid">
      <label>Source Name
        <input id="inName" type="text" maxlength="64" placeholder="My PC / NAS">
      </label>
      <label>Server Address (IP, IP:port, or https://...)
        <input id="inUrl" type="text" maxlength="200" placeholder="PC-LAN-IP:4178">
      </label>
    </div>
    <div class="row">
      <button id="saveUseBtn" class="btn-pri" type="button" onclick="saveSource(true)">Save &amp; Use</button>
      <button id="saveOnlyBtn" class="btn-soft" type="button" onclick="saveSource(false)">Save Only</button>
      <button id="testInputBtn" class="btn-soft" type="button" onclick="testInput()">Test Connection</button>
    </div>
    <p class="hint">Tip: You can type just your PC's LAN IP (default port 4178 and <code>http://</code> are added automatically). Remote servers must use <code>https://</code>.</p>
  </section>

  <section class="panel">
    <h2><span>Saved Sources</span><button class="btn-soft" style="padding:7px 12px;font-size:13px" type="button" onclick="loadSources()">Refresh</button></h2>
    <div id="sourceList" class="cards"><div class="empty">Loading saved sources...</div></div>
  </section>
</div>
<script>
var state = { sources: [], activeUrl: '', runningUrl: '', switching: false, hookArmed: false, catalogReady: false };
var editingId = null;

function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function showBanner(kind, msg){
  var b = document.getElementById('banner');
  b.className = 'banner show ' + kind;
  b.textContent = msg;
}
function hideBanner(){
  document.getElementById('banner').className = 'banner';
}
async function api(path, body){
  var opts = body ? { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) } : { method:'GET' };
  var r = await fetch(path, opts);
  var j = {};
  try { j = await r.json(); } catch(e){}
  if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
  return j;
}
function render(){
  var ph = document.getElementById('pillHook');
  var pc = document.getElementById('pillCat');
  if (state.hookArmed){ ph.textContent = 'Store Hook: Armed'; ph.className = 'pill ok'; }
  else if (!state.activeUrl){ ph.textContent = 'Setup Needed'; ph.className = 'pill warn'; }
  else { ph.textContent = 'Store Hook: Arming...'; ph.className = 'pill warn'; }
  if (state.catalogReady){ pc.textContent = 'Catalog: Ready'; pc.className = 'pill ok'; }
  else { pc.textContent = state.activeUrl ? 'Catalog: Loading...' : 'Catalog: No Source'; pc.className = 'pill'; }

  if (state.switching){
    showBanner('info', 'Switching live to ' + state.activeUrl + ' — please wait for "New source ready!" notification, then reopen PlayStation Store. No reboot needed!');
  } else if (!state.activeUrl){
    showBanner('info', 'No Store source configured yet. Add your PC/NAS server IP below and press Save & Use!');
  }

  var list = document.getElementById('sourceList');
  if (!state.sources.length){
    list.innerHTML = '<div class="empty">No saved sources yet. Add one above to get started.</div>';
    return;
  }
  var html = '';
  for (var i = 0; i < state.sources.length; i++){
    var s = state.sources[i];
    var isActive = s.url === state.activeUrl;
    var isRunning = s.url === state.runningUrl;
    html += '<div class="card' + (isActive ? ' active' : '') + '">'
      + '<div class="card-info">'
      + '<div class="card-title">' + esc(s.name)
      + (isRunning ? ' <span class="tag live">Running</span>' : '')
      + (isActive && !isRunning ? ' <span class="tag pending">Switching...</span>' : '')
      + (isActive && isRunning ? ' <span class="tag">Active</span>' : '')
      + '</div>'
      + '<div class="card-url">' + esc(s.url) + '</div>'
      + '<div class="card-meta" id="meta-' + esc(s.id) + '"></div>'
      + '</div>'
      + '<div class="row" style="margin-top:0">'
      + (!isActive ? '<button class="btn-ok" type="button" onclick="activateSource(\'' + esc(s.id) + '\')">Use</button>' : '')
      + '<button class="btn-soft" type="button" onclick="testCard(\'' + esc(s.id) + '\',\'' + esc(s.url) + '\')">Test</button>'
      + '<button class="btn-soft" type="button" onclick="startEdit(\'' + esc(s.id) + '\')">Edit</button>'
      + '<button class="btn-del" type="button" onclick="deleteSource(\'' + esc(s.id) + '\')">Delete</button>'
      + '</div></div>';
  }
  list.innerHTML = html;
}
async function loadSources(){
  try {
    state = await api('/api/sources');
    render();
  } catch(e){
    showBanner('err', 'Failed to load sources: ' + e.message);
  }
}
function startEdit(id){
  var s = state.sources.find(function(x){ return x.id === id; });
  if (!s) return;
  editingId = id;
  document.getElementById('formTitle').textContent = 'Edit Source';
  document.getElementById('cancelEditBtn').style.display = 'inline-block';
  document.getElementById('saveUseBtn').textContent = 'Update Source';
  document.getElementById('saveOnlyBtn').style.display = 'none';
  document.getElementById('inName').value = s.name;
  document.getElementById('inUrl').value = s.url;
  document.getElementById('inName').focus();
}
function cancelEdit(){
  editingId = null;
  document.getElementById('formTitle').textContent = 'Add New Source';
  document.getElementById('cancelEditBtn').style.display = 'none';
  document.getElementById('saveUseBtn').textContent = 'Save & Use';
  document.getElementById('saveOnlyBtn').style.display = 'inline-block';
  document.getElementById('inName').value = '';
  document.getElementById('inUrl').value = '';
}
async function saveSource(activate){
  var name = document.getElementById('inName').value.trim();
  var url = document.getElementById('inUrl').value.trim();
  if (!url){ showBanner('err', 'Enter a server IP or URL first.'); return; }
  try {
    if (editingId){
      var res = await api('/api/sources/update', { id: editingId, name: name, url: url });
      cancelEdit();
      state = res;
      render();
      if (!state.switching) showBanner('ok', 'Source updated!');
    } else {
      var res2 = await api('/api/sources/add', { name: name, url: url, activate: activate });
      document.getElementById('inName').value = '';
      document.getElementById('inUrl').value = '';
      state = res2;
      render();
      if (!state.switching){
        showBanner('ok', activate ? 'Source saved and activated! Watch for "Ready!" notification then open PlayStation Store.' : 'Source saved.');
      }
    }
  } catch(e){
    showBanner('err', e.message);
  }
}
async function activateSource(id){
  try {
    state = await api('/api/sources/activate', { id: id });
    render();
    if (!state.switching) showBanner('ok', 'Source activated! Watch for "Ready!" notification then open PlayStation Store.');
  } catch(e){
    showBanner('err', e.message);
  }
}
async function deleteSource(id){
  try {
    state = await api('/api/sources/delete', { id: id });
    if (editingId === id) cancelEdit();
    render();
    showBanner('info', 'Source removed.');
  } catch(e){
    showBanner('err', e.message);
  }
}
async function testInput(){
  var url = document.getElementById('inUrl').value.trim();
  if (!url){ showBanner('err', 'Enter a server IP or URL to test.'); return; }
  showBanner('info', 'Testing connection...');
  try {
    var r = await api('/api/sources/test', { url: url });
    if (r.ok){
      showBanner('ok', 'Online! ' + r.url + (r.games >= 0 ? (' (' + r.games + ' games, ' + r.packages + ' packages)') : ''));
    } else {
      showBanner('err', 'Unreachable: ' + (r.error || r.url));
    }
  } catch(e){
    showBanner('err', e.message);
  }
}
async function testCard(id, url){
  var el = document.getElementById('meta-' + id);
  if (el) el.textContent = 'Testing...';
  try {
    var r = await api('/api/sources/test', { url: url });
    if (el) el.textContent = r.ok
      ? ('Online' + (r.games >= 0 ? (' · ' + r.games + ' games · ' + r.packages + ' packages') : ''))
      : ('Offline (' + (r.error || 'unreachable') + ')');
  } catch(e){
    if (el) el.textContent = 'Error: ' + e.message;
  }
}
loadSources();
setInterval(function(){ if (!editingId) loadSources(); }, 5000);
</script>
</body>
</html>
)KFCUI"
