// El navegador descifra únicamente los datos vinculados a la contraseña indicada.
window.ITVC_PUBLIC_STATIC = true;
let offlineSession = null;
const offlineResponse = (body,status=200) => new Response(JSON.stringify(body),{
  status,headers:{'Content-Type':'application/json; charset=utf-8'}});
const offlineBytes = value => Uint8Array.from(atob(value),char=>char.charCodeAt(0));

window.ITVC_AUTH_FETCH = async (path,options={}) => {
  const url=new URL(path,location.href);
  if (url.pathname==='/api/login' && options.method==='POST') {
    const {username='',password=''}=JSON.parse(options.body||'{}');
    const response=await fetch('./access.json',{cache:'no-store'});
    if (!response.ok) return offlineResponse({error:'No se pudo cargar el acceso'},503);
    const account=(await response.json()).find(row=>row.username===String(username).trim().toLowerCase());
    if (!account) return offlineResponse({error:'Usuario o contraseña incorrectos'},401);
    try {
      const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(String(password)),
        'PBKDF2',false,['deriveKey']);
      const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:offlineBytes(account.salt),
        iterations:600000},material,{name:'AES-GCM',length:256},false,['decrypt']);
      const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:offlineBytes(account.nonce),
        additionalData:new TextEncoder().encode(account.username)},key,offlineBytes(account.payload));
      offlineSession=JSON.parse(new TextDecoder().decode(clear));
      return offlineResponse({username:offlineSession.username,admin:offlineSession.admin});
    } catch {return offlineResponse({error:'Usuario o contraseña incorrectos'},401);}
  }
  if (url.pathname==='/api/logout') {offlineSession=null;return offlineResponse({ok:true});}
  if (!offlineSession) return offlineResponse({error:'Inicia sesión'},401);
  if (url.pathname==='/api/session') return offlineResponse({username:offlineSession.username,admin:offlineSession.admin});
  if (url.pathname==='/api/sitios') return offlineResponse(offlineSession.sites);
  if (url.pathname==='/api/continuidad') return offlineResponse(offlineSession.continuity);
  if (url.pathname==='/api/key') {
    const key=offlineSession.keys[url.searchParams.get('station')];
    return key?offlineResponse({key}):offlineResponse({error:'Estación no autorizada'},403);
  }
  return offlineResponse({error:'Consulta no disponible en esta publicación'},403);
};
