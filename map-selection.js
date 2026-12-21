// La lista y el mapa comparten selectedFlows: la geometría sigue visible al filtrar.
let mapFlows = [];
let areaMode = '';
let areaStart = null;
let areaShape = null;
let areaPointerId = null;
const spotlightLayer = L.layerGroup().addTo(map);
let spotlightTimer = null;

function flowLabel(item) {
  return `${item.code} · ${item.site.nombre}: ${item.flow.origen || 'Origen'} → ${item.flow.destino || 'Destino'}`;
}

function changeFlow(key, selected) {
  if (selected) selectedFlows.add(key);
  else selectedFlows.delete(key);
  updateFlowOptions();
  renderMap(allData || data);
  refresh();
}

function pointSegmentDistance(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy || 1)));
  return Math.hypot(p.x-a.x-t*dx, p.y-a.y-t*dy);
}

function nearbyFlows(point) {
  return mapFlows.map(item => {
    const pts = item.coords.map(ll => map.latLngToContainerPoint(ll));
    const distance = Math.min(...pts.slice(1).map((p,i) => pointSegmentDistance(point, pts[i], p)));
    const arrowDistance = point.distanceTo(pts.at(-1));
    return {item, distance: Math.min(distance, arrowDistance)};
  }).filter(x => x.distance <= 14).sort((a,b) => a.distance-b.distance).map(x => x.item);
}

function chooseFlows(items, latlng) {
  if (!items.length) return;
  if (items.length === 1) return changeFlow(items[0].key, !selectedFlows.has(items[0].key));
  const html = `<div class="flow-chooser"><strong>${items.length} movimientos aquí</strong><p>Elige cuál cambiar:</p>${items.map(item => `<button type="button" data-map-flow="${esc(item.key)}" aria-pressed="${selectedFlows.has(item.key)}"><span class="chooser-check">${selectedFlows.has(item.key) ? '✓' : '+'}</span><span>${esc(flowLabel(item))}</span></button>`).join('')}</div>`;
  L.popup({maxWidth:320, className:'flow-choice-popup'}).setLatLng(latlng).setContent(html).openOn(map);
}

renderMap = function(d) {
  if (!d) return;
  mapLayer.clearLayers();
  mapFlows = [];
  const totals = new Map(d.flujos.map(f => [flowKey(f.proyecto,f.archivo,f.flujo), f.total]));
  const stationKeys = new Set(d.estaciones.map(s => s.proyecto+'|||'+s.archivo));
  for (const site of sites) {
    if (!stationKeys.has(site.proyecto+'|||'+site.archivo)) continue;
    const station = L.circleMarker([site.latitud,site.longitud], {radius:9,color:'#fff',weight:3,fillColor:'#d8792a',fillOpacity:1});
    station.bindPopup(`<strong>${esc(site.nombre)}</strong><br>${esc(site.proyecto)}<br>${esc(site.archivo)}`).addTo(mapLayer);
    for (const [code,flow] of Object.entries(site.flujos || {})) {
      const key = flowKey(site.proyecto,site.archivo,code);
      if (!totals.has(key) || !Array.isArray(flow.recorrido) || flow.recorrido.length < 2) continue;
      mapFlows.push({key,code,site,flow,total:totals.get(key),coords:flow.recorrido.map(p => [p[1],p[0]])});
    }
  }
  // Dibujar los tenues primero: las rutas elegidas conservan el protagonismo.
  for (const item of [...mapFlows].sort((a,b) => Number(selectedFlows.has(a.key))-Number(selectedFlows.has(b.key)))) {
    const active = selectedFlows.has(item.key);
    L.polyline(item.coords, {color:active?'#0b8190':'#718f99',weight:active?Math.min(9,Math.max(3,3+Math.log10(item.total+1))):3,opacity:active?.82:.42,dashArray:active?null:'5 7',interactive:false,lineCap:'round'}).addTo(mapLayer);
    const last = item.flow.recorrido.at(-1), prev = item.flow.recorrido.at(-2);
    const angle = Math.atan2(last[1]-prev[1],last[0]-prev[0])*180/Math.PI;
    L.marker([last[1],last[0]], {icon:L.divIcon({className:'flow-arrow-icon',iconSize:[24,24],iconAnchor:[12,12],html:`<span class="map-arrow ${active?'':'map-arrow-muted'}" style="transform:rotate(${-angle}deg)">➤</span>`})})
      .on('click', e => {L.DomEvent.stopPropagation(e); if (!areaMode) chooseFlows(nearbyFlows(map.latLngToContainerPoint(e.latlng)), e.latlng)})
      .bindTooltip(`${esc(flowLabel(item))}<br>${fmt(item.total)} vehículos`, {className:'flow-tip'})
      .addTo(mapLayer);
  }
  $('map-count').textContent = `${selectedFlows.size} de ${mapFlows.length} seleccionados`;
};

map.on('click', e => {if (!areaMode) chooseFlows(nearbyFlows(map.latLngToContainerPoint(e.latlng)), e.latlng)});
map.getContainer().addEventListener('click', e => {
  const button = e.target.closest('[data-map-flow]');
  if (!button) return;
  changeFlow(button.dataset.mapFlow, !selectedFlows.has(button.dataset.mapFlow));
  map.closePopup();
});

$('flow-chart').addEventListener('click', e => {
  const button = e.target.closest('[data-locate-flow]');
  if (!button) return;
  const item = mapFlows.find(flow => flow.key === button.dataset.locateFlow);
  if (!item) return;
  spotlightLayer.clearLayers();
  clearTimeout(spotlightTimer);
  const bounds = L.latLngBounds(item.coords);
  if (!map.getBounds().contains(bounds)) map.fitBounds(bounds.pad(.25), {maxZoom:17});
  L.polyline(item.coords, {color:'#fff',weight:15,opacity:.95,interactive:false,className:'flow-spotlight'}).addTo(spotlightLayer);
  L.polyline(item.coords, {color:'#08b7c2',weight:7,opacity:1,interactive:false,className:'flow-spotlight'}).addTo(spotlightLayer);
  L.circleMarker(item.coords.at(-1), {radius:10,color:'#fff',weight:3,fillColor:'#08b7c2',fillOpacity:1,interactive:false,className:'flow-spotlight'}).addTo(spotlightLayer);
  spotlightTimer = setTimeout(() => spotlightLayer.clearLayers(), 4000);
});

function setAreaMode(mode) {
  areaMode = areaMode === mode ? '' : mode;
  for (const [id,value] of [['box-add','add'],['box-remove','remove']]) {
    $(id).classList.toggle('active',areaMode===value);
    $(id).setAttribute('aria-pressed',String(areaMode===value));
  }
  map.getContainer().classList.toggle('area-selecting',!!areaMode);
  if (areaMode) map.dragging.disable();
  else map.dragging.enable();
  clearAreaDrag();
}
$('box-add').addEventListener('click', () => setAreaMode('add'));
$('box-remove').addEventListener('click', () => setAreaMode('remove'));
const mapElement = map.getContainer();
function areaPoint(e) {
  const rect = mapElement.getBoundingClientRect();
  return L.point(e.clientX-rect.left,e.clientY-rect.top);
}
function clearAreaDrag() {
  if (areaPointerId !== null && mapElement.hasPointerCapture(areaPointerId)) mapElement.releasePointerCapture(areaPointerId);
  areaPointerId = null;
  areaStart = null;
  if (areaShape) {map.removeLayer(areaShape);areaShape=null;}
}
mapElement.addEventListener('pointerdown', e => {
  if (!areaMode || e.button !== 0 || e.target.closest('.leaflet-control')) return;
  clearAreaDrag();
  areaPointerId = e.pointerId;
  mapElement.setPointerCapture(e.pointerId);
  areaStart = areaPoint(e);
  const latlng = map.containerPointToLatLng(areaStart);
  areaShape = L.rectangle(L.latLngBounds(latlng,latlng), {color:areaMode==='add'?'#087b88':'#a04f4f',weight:2,fillOpacity:.12,interactive:false}).addTo(map);
  e.preventDefault();
});
mapElement.addEventListener('pointermove', e => {
  if (e.pointerId !== areaPointerId || !areaShape) return;
  areaShape.setBounds(L.latLngBounds(map.containerPointToLatLng(areaStart),map.containerPointToLatLng(areaPoint(e))));
});

function segmentHitsBox(a,b,box) {
  if (box.contains(a) || box.contains(b)) return true;
  const p=map.latLngToContainerPoint(a), q=map.latLngToContainerPoint(b);
  const sw=map.latLngToContainerPoint(box.getSouthWest()), ne=map.latLngToContainerPoint(box.getNorthEast());
  const left=Math.min(sw.x,ne.x),right=Math.max(sw.x,ne.x),top=Math.min(sw.y,ne.y),bottom=Math.max(sw.y,ne.y);
  let lo=0,hi=1; const dx=q.x-p.x,dy=q.y-p.y;
  for (const [v,w] of [[-dx,p.x-left],[dx,right-p.x],[-dy,p.y-top],[dy,bottom-p.y]]) {
    if (!v) {if (w<0) return false; continue;}
    const t=w/v;
    if (v<0) lo=Math.max(lo,t); else hi=Math.min(hi,t);
    if (lo>hi) return false;
  }
  return true;
}
mapElement.addEventListener('pointerup', e => {
  if (e.pointerId !== areaPointerId || !areaShape) return;
  const startPoint=areaStart,endPoint=areaPoint(e);
  areaShape.setBounds(L.latLngBounds(map.containerPointToLatLng(startPoint),map.containerPointToLatLng(endPoint)));
  const bounds=areaShape.getBounds();
  clearAreaDrag();
  if (startPoint.distanceTo(endPoint)<8) return;
  for (const item of mapFlows) {
    if (item.coords.slice(1).some((p,i) => segmentHitsBox(item.coords[i],p,bounds))) {
      if (areaMode==='add') selectedFlows.add(item.key); else selectedFlows.delete(item.key);
    }
  }
  updateFlowOptions(); renderMap(allData || data); refresh(); setAreaMode(areaMode);
});
mapElement.addEventListener('pointercancel', e => {if (e.pointerId===areaPointerId) clearAreaDrag()});
document.addEventListener('keydown', e => {if (e.key==='Escape' && areaMode) setAreaMode(areaMode)});
