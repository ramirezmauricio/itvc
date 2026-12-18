const authBase = window.ITVC_AUTH_BASE || '';
const authFetch = window.ITVC_AUTH_FETCH || ((path, options = {}) => fetch(authBase + path, {
  ...options, headers: {'Content-Type': 'application/json',
    ...(sessionStorage.getItem('itvc_token') ? {'Authorization':'Bearer '+sessionStorage.getItem('itvc_token')} : {}),
    ...(options.headers || {})},
  credentials: authBase ? 'omit' : 'include'
}));
let finishAuth;
window.itvcReady = new Promise(resolve => { finishAuth = resolve; });

function showUser(user) {
  document.body.classList.add('authenticated');
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('account-name').textContent = user.username;
  document.getElementById('account-tools').classList.remove('hidden');
  if (!user.admin) document.querySelectorAll('.upload').forEach(link => link.remove());
  else if (!window.ITVC_PUBLIC_STATIC) document.getElementById('manage-users').classList.remove('hidden');
  finishAuth(user);
}

async function signIn(username, password) {
  const response = await authFetch('/api/login', {method:'POST', body:JSON.stringify({username,password})});
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'No se pudo iniciar sesión');
  if (result.token) sessionStorage.setItem('itvc_token', result.token);
  showUser(result);
}

function welcomeMap() {
  const map = L.map('welcome-map', {zoomControl:false, dragging:false, scrollWheelZoom:false,
    doubleClickZoom:false, touchZoom:false, keyboard:false, attributionControl:false})
    .setView([-16.507, -68.135], 12);
  L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {maxZoom:18}).addTo(map);
  for (let i = 0; i < 48; i++) {
    const lat = -16.59 + Math.random() * .15, lon = -68.20 + Math.random() * .13;
    L.circleMarker([lat,lon], {radius:5 + Math.random() * 4, color:'#435329', weight:1.5,
      fillColor:'#b9ce50', fillOpacity:.95, interactive:false}).addTo(map);
  }
  const points=document.createElement('div');points.className='welcome-points';
  for(let i=0;i<34;i++){
    const dot=document.createElement('span');dot.style.left=(4+Math.random()*92)+'%';
    dot.style.top=(5+Math.random()*89)+'%';points.append(dot);
  }
  document.getElementById('login-screen').append(points);
  setTimeout(() => map.invalidateSize(), 100);
}

async function openUsers() {
  const panel = document.getElementById('users-panel');
  panel.classList.remove('hidden');
  const [users, sites] = await Promise.all([
    authFetch('/api/users').then(r => r.json()), authFetch('/api/sitios').then(r => r.json())
  ]);
  document.getElementById('user-list').textContent = users.map(u => u.username).join(' · ');
  const projects = [...new Set(sites.map(s => s.proyecto))];
  document.getElementById('user-grants').innerHTML = projects.map(project => {
    const stations = sites.filter(s => s.proyecto === project);
    return `<fieldset><legend>${escapeHtml(project)}</legend><label><input type="checkbox" data-project="${escapeHtml(project)}"> Todas las estaciones del proyecto, incluidas las futuras</label>` +
      stations.map(s => `<label><input type="checkbox" data-station="${escapeHtml(s.proyecto+'|||'+s.archivo)}"> ${escapeHtml(s.nombre)}</label>`).join('') + '</fieldset>';
  }).join('');
}
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

document.getElementById('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const error = document.getElementById('login-error');
  error.textContent = '';
  try { await signIn(document.getElementById('login-user').value, document.getElementById('login-password').value); }
  catch (reason) { error.textContent = reason.message; }
});
document.getElementById('logout').addEventListener('click', async () => {
  await authFetch('/api/logout', {method:'POST', body:'{}'});
  sessionStorage.removeItem('itvc_token');
  location.reload();
});
document.getElementById('manage-users').addEventListener('click', openUsers);
document.getElementById('close-users').addEventListener('click', () => document.getElementById('users-panel').classList.add('hidden'));
document.getElementById('user-form').addEventListener('submit', async event => {
  event.preventDefault();
  const grants = {projects:[...document.querySelectorAll('[data-project]:checked')].map(x => x.dataset.project),
    stations:[...document.querySelectorAll('[data-station]:checked')].map(x => x.dataset.station)};
  const status = document.getElementById('user-status');
  try {
    const response = await authFetch('/api/users', {method:'POST', body:JSON.stringify({
      username:document.getElementById('new-user').value,
      password:document.getElementById('new-password').value, grants})});
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'No se pudo crear el usuario');
    status.textContent = `Usuario ${result.username} creado.`;
    document.getElementById('user-form').reset();
    await openUsers();
  } catch (reason) { status.textContent = reason.message; }
});

welcomeMap();
authFetch('/api/session').then(async response => {
  if (response.ok) showUser(await response.json());
}).catch(() => {});
