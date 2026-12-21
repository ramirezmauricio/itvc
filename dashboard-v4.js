const CLASSES=['Automóvil','Camioneta','Minibus','Microbus','Bus (2 ejes)','Bus (3 ejes)','Camión Mediano','Camión Grande (2 ejes)','Camión Grande (3 ejes)','Camión Semi-remolque y Cisterna','Camión Remolque','Maquinaria Pesada y Otros','Motocicletas','Motocicleta','Ligero','Bus','Camion','Trailer','Maquinaria','Público Livianos','Particular Livianos','Mediano','Pesado','Alta Capacidad'];
const $=id=>document.getElementById(id);
const fmt=n=>Number(n||0).toLocaleString('es-BO');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const map=L.map('map',{zoomControl:false}).setView([-16.503,-68.135],12);
L.control.zoom({position:'bottomright'}).addTo(map);
L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',{maxZoom:20,attribution:'&copy; Google Maps',className:'google-gray-tiles'}).addTo(map);
const mapLayer=L.layerGroup().addTo(map);
let projects=[],sites=[],scope=null,data=null,allData=null,selectionData=null,availableClasses=CLASSES,selectedClasses=new Set(CLASSES),selectedFlows=new Set(),granularity='15min',requestId=0,overviewPositioned=false,lastDetailStation='';
const flowKey=(project,workbook,flow)=>[project,workbook,flow].join('|||');
function shortDate(iso){if(!/^\d{4}-\d{2}-\d{2}$/.test(iso||''))return iso||'';return `${iso.slice(8,10)}/${iso.slice(5,7)}/${iso.slice(0,4)}`}
function dateLabel(iso){if(!iso)return 'Sin fecha';const [year,month,day]=iso.split('-').map(Number);const weekday=new Intl.DateTimeFormat('es-BO',{weekday:'long',timeZone:'UTC'}).format(new Date(Date.UTC(year,month-1,day,12)));return `${weekday.charAt(0).toUpperCase()+weekday.slice(1)} ${String(day).padStart(2,'0')}/${String(month).padStart(2,'0')}/${year}`}

const allFlowOptions=()=>sites.filter(s=>(!$('project').value||s.proyecto===$('project').value)&&(!$('station').value||s.proyecto+'|||'+s.archivo===$('station').value)).flatMap(s=>Object.entries(s.flujos||{}).map(([code,details])=>({key:flowKey(s.proyecto,s.archivo,code),code,site:s,details}))).sort((a,b)=>a.site.nombre.localeCompare(b.site.nombre,'es')||a.code.localeCompare(b.code,'es',{numeric:true}));
async function getJSON(url){return staticGetJSON(url)}
function params({scopeOnly=false}={}){const p=new URLSearchParams();if($('project').value)p.set('proyecto',$('project').value);if($('station').value)p.set('estacion',$('station').value);if($('format').value)p.set('formato',$('format').value);if(!scopeOnly){if($('date').value){p.set('desde',$('date').value);p.set('hasta',$('date').value)}if(selectedClasses.size===0)p.set('sin_clases','1');else for(const cls of availableClasses.filter(x=>selectedClasses.has(x)))p.append('clase',cls);if(selectedFlows.size===0)p.set('sin_flujos','1');else for(const key of selectedFlows)p.append('movimiento',key);p.set('resolucion',granularity)}return p}
function updateFormatOptions(site){const files=site.archivos?.length?site.archivos:[site.archivo];$('format').innerHTML=files.map(file=>`<option value="${esc(file)}">${esc(file.replace(/\.xlsx$/i,''))}</option>`).join('');$('format').value=site.archivo}
function updateStationOptions(){const prior=$('station').value;const options=sites.filter(s=>!$('project').value||s.proyecto===$('project').value);$('station').innerHTML=options.map(s=>`<option value="${esc(s.proyecto+'|||'+s.archivo)}">${esc(s.nombre)} · ${esc(s.archivo)}</option>`).join('');if(options.some(s=>s.proyecto+'|||'+s.archivo===prior))$('station').value=prior}
function updateGlobalExport(){const link=$('global-export'),station=$('station').value;const flows=[...selectedFlows].filter(key=>key.startsWith(station+'|||'));const enabled=Boolean(station&&flows.length);const query=new URLSearchParams({estacion:station});flows.forEach(flow=>query.append('movimiento',flow));if(enabled)link.href='/api/dashboard.formatos.zip?'+query;else link.removeAttribute('href');link.classList.toggle('disabled',!enabled);link.setAttribute('aria-disabled',String(!enabled))}
function updateFlowOptions({reset=false}={}){const options=allFlowOptions();if(reset)selectedFlows=new Set(options.map(x=>x.key));else selectedFlows=new Set([...selectedFlows].filter(x=>options.some(o=>o.key===x)));$('flows').innerHTML=options.length?options.map(x=>`<label><input type="checkbox" data-flow="${esc(x.key)}" ${selectedFlows.has(x.key)?'checked':''}><b>${esc(x.code)}</b> ${esc(x.site.nombre)}<span>${esc(x.details.origen||'')} → ${esc(x.details.destino||'')}</span></label>`).join(''):'<div class="empty">No hay flujos dibujados.</div>';const all=options.length&&selectedFlows.size===options.length;$('all-flows').textContent=all?'Deseleccionar todos':'Seleccionar todos';updateGlobalExport()}
function updateClassOptions(){$('classes').innerHTML=availableClasses.map(cls=>`<label><input type="checkbox" data-class="${esc(cls)}" ${selectedClasses.has(cls)?'checked':''}>${esc(cls)}</label>`).join('');$('all-classes').textContent=selectedClasses.size===availableClasses.length?'Deseleccionar todos':'Seleccionar todos'}
async function updateScope(){const prior=$('date').value;scope=await getJSON('/api/dashboard?'+params({scopeOnly:true}));availableClasses=scope.clases_disponibles||CLASSES;selectedClasses=new Set(availableClasses);updateClassOptions();$('date').innerHTML=scope.dias.map(x=>`<option value="${x.fecha}">${dateLabel(x.fecha)}</option>`).join('');if(scope.dias.some(x=>x.fecha===prior))$('date').value=prior;await refresh()}
async function refresh(){const id=++requestId;const p=params();const summary=new URLSearchParams();if($('station').value)summary.set('estacion',$('station').value);if($('format').value)summary.set('formato',$('format').value);if(selectedFlows.size===0)summary.set('sin_flujos','1');else for(const key of selectedFlows)summary.append('movimiento',key);try{const [result,selected]=await Promise.all([getJSON('/api/dashboard?'+p),getJSON('/api/dashboard?'+summary)]);if(id!==requestId)return;data=result;selectionData=selected;$('export').href='/api/dashboard.csv?'+p;render()}catch(error){$('context').textContent=error.message}}
function render(){const d=data,top=allData||d;if(!d)return;const project=$('project').selectedOptions[0]?.textContent||'Todos los proyectos';const station=$('station').selectedOptions[0]?.textContent||'Todas las estaciones';const date=dateLabel($('date').value);$('selected-date-title').textContent=date;$('period-date').textContent=date;$('context').textContent=`${project} · ${station} · ${date} · ${selectedClasses.size} clases · ${selectedFlows.size} flujos`;$('export').textContent=`Descargar CSV · ${date}`;$('kpi-total').textContent=fmt(top.total);$('kpi-stations').textContent=fmt(top.resumen.flujos);$('kpi-days').textContent=fmt(top.resumen.jornadas);$('kpi-peak').textContent=top.resumen.hora_pico||'—';$('peak-volume').textContent=top.resumen.hora_pico?`${fmt(top.resumen.volumen_pico)} vehículos en ${top.resumen.jornadas} jornada(s)`:'Sin datos en la selección';$('period-title').textContent=granularity==='hora'?'Perfil por hora':'Perfil de 15 minutos';$('table-resolution').textContent=granularity==='hora'?'Cada hora':'Cada 15 minutos';$('table-caption').textContent=`${date} · ${d.tabla.length} intervalos · ${d.clases.length} tipos de vehículo`;$('export').classList.toggle('disabled',!d.tabla.length);renderMap(top);renderFlowRanking(selectionData||d);renderBars('daily-chart',(selectionData||d).dias.map(x=>({label:shortDate(x.fecha),value:x.total,title:dateLabel(x.fecha)})));renderLine('period-chart',d.periodos.map(x=>({label:x.hora,value:x.total})));renderClasses(d);renderTable(d)}
function renderMap(d){mapLayer.clearLayers();const totals=new Map(d.flujos.map(f=>[flowKey(f.proyecto,f.archivo,f.flujo),f.total]));const stationKeys=new Set(d.estaciones.map(s=>s.proyecto+'|||'+s.archivo));let visible=0;let bounds=[];for(const site of sites){if(!stationKeys.has(site.proyecto+'|||'+site.archivo))continue;const latlng=[site.latitud,site.longitud];bounds.push(latlng);L.circleMarker(latlng,{radius:9,color:'#fff',weight:3,fillColor:'#d8792a',fillOpacity:1}).bindPopup(`<strong>${esc(site.nombre)}</strong><br>${esc(site.proyecto)}<br>${esc(site.archivo)}`).addTo(mapLayer);for(const [code,flow] of Object.entries(site.flujos||{})){const total=totals.get(flowKey(site.proyecto,site.archivo,code));if(total===undefined||!Array.isArray(flow.recorrido)||flow.recorrido.length<2)continue;visible++;const coords=flow.recorrido.map(p=>[p[1],p[0]]);L.polyline(coords,{color:'#0b8190',weight:Math.min(9,Math.max(3,3+Math.log10(total+1))),opacity:.72}).bindTooltip(`<b>${esc(code)}</b> · ${fmt(total)} vehículos<br>${esc(flow.origen)} → ${esc(flow.destino)}`,{className:'flow-tip'}).addTo(mapLayer);const last=flow.recorrido.at(-1),prev=flow.recorrido.at(-2),angle=Math.atan2(last[1]-prev[1],last[0]-prev[0])*180/Math.PI;L.marker([last[1],last[0]],{icon:L.divIcon({className:'',iconSize:[20,20],html:`<span class="map-arrow" style="transform:rotate(${-angle}deg)">➤</span>`})}).addTo(mapLayer)}}$('map-count').textContent=`${visible} flujo${visible===1?'':'s'}`;}
function renderFlowRanking(d){const rows=[...d.flujos].sort((a,b)=>b.total-a.total);const max=Math.max(1,...rows.map(x=>x.total));$('flow-chart').innerHTML=rows.length?rows.map(x=>`<div class="rank-row"><div class="rank-meta"><button type="button" class="rank-locate" data-locate-flow="${esc(flowKey(x.proyecto,x.archivo,x.flujo))}" title="Mostrar en el mapa">${esc(x.flujo)} · ${esc(x.estacion)} <span aria-hidden="true">⌖</span></button><b>${fmt(x.total)}</b></div><div class="rank-sub">${esc(x.origen||'Origen')} → ${esc(x.destino||'Destino')}</div><div class="bar-track"><div class="bar-fill" style="width:${x.total/max*100}%"></div></div></div>`).join(''):'<div class="empty">No hay flujos con la selección actual.</div>'}
function chartFrame(values,{height=215,bottom=36}={}){const max=Math.max(1,...values),W=600,H=height,top=15,left=43,right=12,plotH=H-top-bottom,plotW=W-left-right;const grid=[0,.25,.5,.75,1].map(r=>`<line class="grid" x1="${left}" x2="${W-right}" y1="${top+plotH*(1-r)}" y2="${top+plotH*(1-r)}"/><text x="${left-5}" y="${top+plotH*(1-r)+4}" text-anchor="end">${compact(max*r)}</text>`).join('');return {max,W,H,top,bottom,left,right,plotH,plotW,grid}}
function compact(n){return n>=1000000?(n/1000000).toFixed(1)+'M':n>=1000?Math.round(n/1000)+'k':Math.round(n).toString()}
function renderBars(id,items){if(!items.length){$(id).innerHTML='<div class="empty">Sin fechas para mostrar.</div>';return}const c=chartFrame(items.map(x=>x.value),{height:270,bottom:85}),slot=c.plotW/items.length,width=Math.min(44,slot*.65),labels=items.map((x,i)=>{const h=x.value/c.max*c.plotH,px=c.left+i*slot+slot/2;return `<rect class="bar" x="${px-width/2}" y="${c.top+c.plotH-h}" width="${width}" height="${h}" rx="3"><title>${esc(x.title)}: ${fmt(x.value)} vehículos</title></rect><text class="bar-value" x="${px}" y="${Math.max(c.top+11,c.top+c.plotH-h-6)}" text-anchor="middle">${fmt(x.value)}</text><text x="${px}" y="${c.H-72}" text-anchor="end" transform="rotate(-48 ${px} ${c.H-72})">${esc(x.label)}</text>`}).join('');$(id).innerHTML=`<svg viewBox="0 0 ${c.W} ${c.H}" role="img" aria-label="Volumen por fecha">${c.grid}${labels}</svg>`}
function renderLine(id,items){if(!items.length){$(id).innerHTML='<div class="empty">Sin periodos para mostrar.</div>';return}const c=chartFrame(items.map(x=>x.value));const coords=items.map((x,i)=>[c.left+i*c.plotW/Math.max(1,items.length-1),c.top+c.plotH-x.value/c.max*c.plotH]);const path=coords.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+','+p[1].toFixed(1)).join(' ');const area=path+` L ${coords.at(-1)[0]},${c.top+c.plotH} L ${c.left},${c.top+c.plotH} Z`;const stride=Math.max(1,Math.ceil(items.length/8));const labels=items.map((x,i)=>i%stride===0||i===items.length-1?`<text x="${coords[i][0]}" y="${c.H-14}" text-anchor="middle">${x.label}</text>`:'').join('');const dots=items.map((x,i)=>`<circle class="point" cx="${coords[i][0]}" cy="${coords[i][1]}" r="${items.length>32?2:4}"><title>${x.label}: ${fmt(x.value)} vehículos</title></circle>`).join('');$(id).innerHTML=`<svg viewBox="0 0 ${c.W} ${c.H}" role="img" aria-label="Volumen por intervalo">${c.grid}<path class="area" d="${area}"/><path class="trend" d="${path}"/>${dots}${labels}</svg>`}
function renderClasses(d){const max=Math.max(1,...d.clases_totales.map(x=>x.total));$('class-chart').innerHTML=d.clases_totales.length?d.clases_totales.map(x=>`<div class="class-item"><span title="${esc(x.clase)}">${esc(x.clase)}</span><div class="class-bar"><i style="width:${x.total/max*100}%"></i></div><b>${fmt(x.total)}</b></div>`).join(''):'<div class="empty">Selecciona al menos una clase vehicular.</div>'}
function renderTable(d){const cols=d.clases;$('table-head').innerHTML=`<tr><th>Hora</th>${cols.map(x=>`<th>${esc(x)}</th>`).join('')}<th class="total-col">Total</th></tr>`;if(!d.tabla.length){$('table-body').innerHTML=`<tr><td class="table-empty" colspan="${cols.length+2}">Sin conteos para esta selección.</td></tr>`;$('table-foot').innerHTML='';return}let last='',html='';const totals=Object.fromEntries(cols.map(x=>[x,0]));for(const row of d.tabla){if(row.fecha!==last){last=row.fecha;html+=`<tr class="date-row"><td colspan="${cols.length+2}">${esc(dateLabel(last))}</td></tr>`}html+=`<tr><td>${esc(row.hora)}</td>${cols.map(x=>{totals[x]+=row.conteos[x]||0;return `<td>${fmt(row.conteos[x])}</td>`}).join('')}<td class="total-col">${fmt(row.total)}</td></tr>`}$('table-body').innerHTML=html;$('table-foot').innerHTML=`<tr><td>Total</td>${cols.map(x=>`<td>${fmt(totals[x])}</td>`).join('')}<td>${fmt(d.total)}</td></tr>`}
const overviewMap=L.map('overview-map',{zoomControl:false}).setView([-16.503,-68.135],12);
L.control.zoom({position:'bottomright'}).addTo(overviewMap);
L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',{maxZoom:20,attribution:'&copy; Google Maps',className:'google-gray-tiles'}).addTo(overviewMap);
const continuityLayer=L.layerGroup().addTo(overviewMap);
const localFlowLayer=L.layerGroup().addTo(overviewMap);
const stationLayer=L.layerGroup().addTo(overviewMap);
let overviewData=null,overviewRequest=0;
function mapScale(){return Math.max(.36,Math.min(1.25,.36+(overviewMap.getZoom()-12)*.15))}
function updateMapScale(){
  const scale=mapScale();
  $('overview-map').style.setProperty('--station-scale',scale.toFixed(2));
  for(const layer of [continuityLayer,localFlowLayer])layer.eachLayer(line=>line.setStyle({weight:line.options.baseWeight*scale}));
}
overviewMap.on('zoomend',updateMapScale);

function selectedProjectSites(){return sites.filter(s=>!$('project').value||s.proyecto===$('project').value)}
function stationId(site){return site.proyecto+'|||'+site.archivo}

function drawFade(coords,link){
  if(!Array.isArray(coords)||coords.length<2)return;
  const n=coords.length-1;
  for(let i=0;i<n;i++){
    const progress=(i+.5)/n;
    const opacity=.08+.43*Math.pow(Math.abs(progress-.5)*2,1.3);
    const latlngs=[[coords[i][1],coords[i][0]],[coords[i+1][1],coords[i+1][0]]];
    L.polyline(latlngs,{color:'#087b88',weight:5*mapScale(),baseWeight:5,opacity,interactive:false,lineCap:'round'}).addTo(continuityLayer);
  }
}

function drawLocalFlows(selected,totals){
  localFlowLayer.clearLayers();
  for(const site of selected){
    if(!(totals.get(stationId(site))>0))continue;
    const center=[site.longitud,site.latitud];
    for(const flow of Object.values(site.flujos||{})){
      const coords=flow.recorrido||[];
      if(coords.length<2)continue;
      const count=coords.length-1;
      for(let i=0;i<count;i++){
        const a=coords[i],b=coords[i+1];
        const midpoint=[(a[0]+b[0])/2,(a[1]+b[1])/2];
        const distance=Math.hypot((midpoint[0]-center[0])*106000,(midpoint[1]-center[1])*111000);
        const opacity=Math.max(.14,.78*Math.exp(-distance/135));
        L.polyline([[a[1],a[0]],[b[1],b[0]]],{color:'#006d78',weight:7*mapScale(),baseWeight:7,opacity,interactive:false,lineCap:'round'}).addTo(localFlowLayer);
      }
    }
  }
}

function renderOverviewMap(){
  stationLayer.clearLayers();continuityLayer.clearLayers();localFlowLayer.clearLayers();
  const selected=selectedProjectSites();
  const totals=new Map((overviewData?.estaciones||[]).map(s=>[s.proyecto+'|||'+s.archivo,s.total]));
  const bounds=[];
  for(const site of selected){
    const total=totals.get(stationId(site))||0;
    const latlng=[site.latitud,site.longitud];bounds.push(latlng);
    const pin=L.marker(latlng,{icon:L.divIcon({className:'',iconSize:[34,34],iconAnchor:[17,17],html:`<div class="station-pin ${total?'':'pending'}" aria-label="Estación de aforo"><span class="pin-core"></span></div>`}),zIndexOffset:1000});
    pin.bindTooltip(`${esc(site.nombre)}<br>${total?fmt(total)+' vehículos registrados':'Pendiente de importación'}`,{direction:'top'});
    pin.on('click',()=>openDetail(site));pin.addTo(stationLayer);
  }
  drawLocalFlows(selected,totals);
  if(!overviewPositioned){if(bounds.length===1)overviewMap.setView(bounds[0],16);else if(bounds.length>1)overviewMap.fitBounds(bounds,{padding:[75,75],maxZoom:16});if(bounds.length)overviewPositioned=true;}
  $('overview-count').textContent=`${selected.length} ${selected.length===1?'estaci\u00f3n':'estaciones'}`;
  $('overview-stations').textContent=fmt((overviewData?.estaciones||[]).length);
  $('overview-total').textContent=fmt(overviewData?.total||0);
  $('overview-projects').textContent=$('project').value?'1':fmt(projects.length);
  $('station-list').innerHTML=selected.length?selected.map((site,i)=>{const total=totals.get(stationId(site))||0;return `<button class="station-card" data-station="${esc(stationId(site))}"><span class="station-number">${String(i+1).padStart(2,'0')}</span><span class="station-card-body"><strong>${esc(site.nombre)}</strong><small>${esc(site.proyecto)} · ${esc(site.archivo)}</small><em class="${total?'':'pending'}">${total?fmt(total)+' vehículos · '+Object.keys(site.flujos||{}).length+' movimientos':'Sin jornadas importadas'}</em></span><span class="station-go">›</span></button>`}).join(''):'<div class="empty">No hay estaciones registradas en este proyecto.</div>';
}

async function renderOverview(){
  const id=++overviewRequest;
  const q=new URLSearchParams();if($('project').value)q.set('proyecto',$('project').value);
  try{
    overviewData=await getJSON('/api/dashboard?'+q);
    if(id!==overviewRequest)return;
    renderOverviewMap();
    try{
      const inferred=await getJSON('/api/continuidad?'+q);
      if(id!==overviewRequest)return;
      continuityLayer.clearLayers();
      const rendered=new Set();
      for(const link of inferred.conexiones||[]){
        const pair=[link.origen.proyecto+'|||'+link.origen.archivo,link.destino.proyecto+'|||'+link.destino.archivo].sort().join('→');
        if(rendered.has(pair))continue;
        rendered.add(pair);drawFade(link.trazado,link);
      }
    }catch(error){if(id===overviewRequest)continuityLayer.clearLayers()}
  }catch(error){if(id===overviewRequest)$('station-list').innerHTML=`<div class="empty">${esc(error.message)}</div>`}
}

async function openDetail(site){
  $('station').value=stationId(site);
  allData=await getJSON('/api/dashboard?'+new URLSearchParams({estacion:stationId(site)}));
  $('global-caption').textContent=`Clasificación principal: ${site.archivo} · todas las fechas y movimientos.`;

  $('global-export').textContent='Descargar CSV';
  $('overview').classList.add('hidden');$('detail').classList.remove('hidden');
  $('station-title').textContent=site.nombre;
  $('station-subtitle').textContent=`${site.proyecto} · ${site.archivo} · ${site.tipo}`;
  updateFormatOptions(site);$('date').value='';availableClasses=CLASSES;selectedClasses=new Set(CLASSES);granularity='15min';if(lastDetailStation!==stationId(site)){map.setView([site.latitud,site.longitud],16);lastDetailStation=stationId(site)}
  document.querySelectorAll('[data-granularity]').forEach(x=>x.classList.toggle('active',x.dataset.granularity==='15min'));
  updateFlowOptions({reset:true});updateClassOptions();
  window.scrollTo(0,0);
  setTimeout(()=>map.invalidateSize(),30);
  await updateScope();
}

function backOverview(){
  $('detail').classList.add('hidden');$('overview').classList.remove('hidden');
  $('station').value='';window.scrollTo(0,0);
  setTimeout(()=>overviewMap.invalidateSize(),30);
}

async function init(){
  [projects,sites]=await Promise.all([getJSON('/api/proyectos'),getJSON('/api/sitios')]);
  $('project').innerHTML='<option value="">Todos los proyectos</option>'+projects.map(x=>`<option value="${esc(x.nombre)}">${esc(x.nombre)}</option>`).join('');
  updateStationOptions();updateClassOptions();await renderOverview();
}
$('project').addEventListener('change',async()=>{updateStationOptions();await renderOverview()});
$('station-list').addEventListener('click',e=>{const card=e.target.closest('[data-station]');if(!card)return;const site=sites.find(s=>stationId(s)===card.dataset.station);if(site)openDetail(site)});
$('back-overview').addEventListener('click',backOverview);
$('station').addEventListener('change',async()=>{const site=sites.find(s=>stationId(s)===$('station').value);if(site)await openDetail(site);else backOverview()});
$('date').addEventListener('change',refresh);$('format').addEventListener('change',updateScope);
$('flows').addEventListener('change',e=>{const input=e.target.closest('input[data-flow]');if(!input)return;input.checked?selectedFlows.add(input.dataset.flow):selectedFlows.delete(input.dataset.flow);updateFlowOptions();refresh()});
$('classes').addEventListener('change',e=>{const input=e.target.closest('input[data-class]');if(!input)return;input.checked?selectedClasses.add(input.dataset.class):selectedClasses.delete(input.dataset.class);updateClassOptions();refresh()});
$('all-flows').addEventListener('click',()=>{const all=allFlowOptions().map(x=>x.key);selectedFlows=selectedFlows.size===all.length?new Set():new Set(all);updateFlowOptions();refresh()});
$('all-classes').addEventListener('click',()=>{selectedClasses=selectedClasses.size===availableClasses.length?new Set():new Set(availableClasses);updateClassOptions();refresh()});
document.querySelectorAll('[data-granularity]').forEach(b=>b.addEventListener('click',()=>{granularity=b.dataset.granularity;document.querySelectorAll('[data-granularity]').forEach(x=>x.classList.toggle('active',x===b));refresh()}));
$('clear').addEventListener('click',async()=>{$('date').selectedIndex=0;selectedClasses=new Set(availableClasses);granularity='15min';document.querySelectorAll('[data-granularity]').forEach(x=>x.classList.toggle('active',x.dataset.granularity==='15min'));updateFlowOptions({reset:true});updateClassOptions();await updateScope()});
window.itvcReady.then(()=>init()).catch(e=>{$('station-list').innerHTML=`<div class="empty">${esc(e.message)}</div>`});
