// Datos cifrados: solo se descifran tras recibir una llave autorizada por el servidor.
const secureCache = new Map();
async function secureJSON(path) {
  const response = await authFetch(path);
  if (!response.ok) throw Error((await response.json()).error || 'Acceso denegado');
  return response.json();
}
async function allowedSites() {
  if (!secureCache.has('sites')) secureCache.set('sites', secureJSON('/api/sitios'));
  return secureCache.get('sites');
}
async function secureBook(site, format) {
  const station = site.proyecto + '|||' + site.archivo;
  const file = site.formats?.[format]?.data;
  if (!file) throw Error('Esta clasificación no está disponible');
  const cacheKey = station + '|' + format;
  if (!secureCache.has(cacheKey)) secureCache.set(cacheKey, (async () => {
    const [{key}, response] = await Promise.all([
      secureJSON('/api/key?station=' + encodeURIComponent(station)), fetch('./' + file,{cache:'no-store'})
    ]);
    if (!response.ok) throw Error('No se pudo cargar el aforo cifrado');
    const bytes = new Uint8Array(await response.arrayBuffer());
    const raw = Uint8Array.from(atob(key), c => c.charCodeAt(0));
    const cryptoKey = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const clear = await crypto.subtle.decrypt({name:'AES-GCM', iv:bytes.slice(0,12),
      additionalData:new TextEncoder().encode(station)}, cryptoKey, bytes.slice(12));
    return JSON.parse(new TextDecoder().decode(clear));
  })());
  return secureCache.get(cacheKey);
}
async function secureExcel(site, format) {
  const station=site.proyecto+'|||'+site.archivo;
  const file=site.formats?.[format]?.excel;
  if (!file) throw Error('Excel no disponible');
  const [{key},response]=await Promise.all([
    secureJSON('/api/key?station='+encodeURIComponent(station)),fetch('./'+file,{cache:'no-store'})
  ]);
  if (!response.ok) throw Error('No se pudo cargar el Excel cifrado');
  const bytes=new Uint8Array(await response.arrayBuffer());
  const raw=Uint8Array.from(atob(key),c=>c.charCodeAt(0));
  const cryptoKey=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),
    additionalData:new TextEncoder().encode(station)},cryptoKey,bytes.slice(12)));
}

function staticFilters(params) {
  return {
    project: params.get('proyecto') || '',
    station: params.get('estacion') || '',
    format: params.get('formato') || '',
    flows: params.getAll('movimiento'),
    noFlows: params.get('sin_flujos') === '1',
    classes: params.getAll('clase').filter(value => CLASSES.includes(value)),
    noClasses: params.get('sin_clases') === '1',
    dateStart: params.get('desde') || '',
    dateEnd: params.get('hasta') || '',
    granularity: params.get('resolucion') === 'hora' ? 'hora' : '15min',
  };
}

function staticSnapshot(book, site, filters) {
  const detected = new Set(book.conteos.map(row => CLASSES[row[3]]));
  const availableClasses = CLASSES.filter(cls => detected.has(cls));
  const selectedClasses = filters.noClasses ? [] : (filters.classes.length
    ? filters.classes.filter(cls => detected.has(cls)) : availableClasses);
  const allowedClasses = new Set(selectedClasses.map(value => CLASSES.indexOf(value)));
  const allowedFlows = new Set(filters.flows.map(value => value.split('|||').at(-1)));
  const matrix = new Map(), days = new Map(), periods = new Map(), classes = new Map();
  const flows = new Map(), quarters = new Map();
  let hasRows = false;

  for (const [flowIndex, dateIndex, timeIndex, classIndex, count] of book.conteos) {
    const day = book.fechas[dateIndex];
    if (filters.dateStart && day < filters.dateStart) continue;
    if (filters.dateEnd && day > filters.dateEnd) continue;
    if (filters.noFlows || (filters.flows.length && !allowedFlows.has(book.flujos[flowIndex]))) continue;
    if (!allowedClasses.has(classIndex)) continue;
    hasRows = true;
    const hour = book.horas[timeIndex];
    const period = filters.granularity === 'hora' ? hour.slice(0, 2) + ':00' : hour;
    const cls = CLASSES[classIndex], flow = book.flujos[flowIndex];
    const matrixKey = day + '|' + period;
    if (!matrix.has(matrixKey)) matrix.set(matrixKey, new Map());
    matrix.get(matrixKey).set(cls, (matrix.get(matrixKey).get(cls) || 0) + count);
    days.set(day, (days.get(day) || 0) + count);
    periods.set(period, (periods.get(period) || 0) + count);
    classes.set(cls, (classes.get(cls) || 0) + count);
    flows.set(flow, (flows.get(flow) || 0) + count);
    const quarterKey = day + '|' + hour;
    quarters.set(quarterKey, (quarters.get(quarterKey) || 0) + count);
  }

  const tabla = [...matrix.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, values]) => {
    const [fecha, hora] = key.split('|');
    return { fecha, hora, total: [...values.values()].reduce((a, b) => a + b, 0),
      conteos: Object.fromEntries(selectedClasses.map(cls => [cls, values.get(cls) || 0])) };
  });
  const dayRows = [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([fecha, total]) => ({fecha, total}));
  const periodRows = [...periods.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([hora, total]) => ({hora, total}));
  const total = dayRows.reduce((sum, row) => sum + row.total, 0);
  const peak = periodRows.reduce((best, row) => !best || row.total > best.total ? row : best, null);
  const flowRows = [...flows.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([code, volume]) => {
    const movement = (site.flujos || {})[code] || {};
    return { proyecto: site.proyecto, archivo: site.archivo, estacion: site.nombre,
      flujo: code, origen: movement.origen || '', destino: movement.destino || '', total: volume };
  });

  const byDay = new Map();
  for (const [key, volume] of [...quarters.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const [day, hour] = key.split('|');
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push([hour, volume]);
  }
  let peakHour = null;
  for (const [day, intervals] of byDay) {
    for (let i = 0; i <= intervals.length - 4; i++) {
      const window = intervals.slice(i, i + 4);
      const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
      if (window.some((row, j) => j > 0 && minutes(row[0]) - minutes(window[j - 1][0]) !== 15)) continue;
      const volume = window.reduce((sum, row) => sum + row[1], 0);
      if (!peakHour || volume > peakHour.volumen) {
        const maximum = Math.max(...window.map(row => row[1]));
        peakHour = { fecha: day, inicio: window[0][0], volumen: volume,
          max_15min: maximum, fhp: maximum ? Math.round(volume / (4 * maximum) * 1000) / 1000 : null };
      }
    }
  }

  const cargoKnown = !availableClasses.some(cls => ['Público Livianos','Particular Livianos','Mediano','Pesado','Alta Capacidad'].includes(cls));
  const cargo = [...classes.entries()].filter(([cls]) => cls.startsWith('Camión') ||
    ['Maquinaria Pesada y Otros','Camion','Trailer','Maquinaria'].includes(cls))
    .reduce((sum, [, volume]) => sum + volume, 0);
  return {
    clases: selectedClasses, clases_disponibles: availableClasses, total, dias: dayRows, periodos: periodRows,
    clases_totales: selectedClasses.map(clase => ({clase, total: classes.get(clase) || 0})),
    flujos: flowRows,
    estaciones: hasRows ? [{proyecto: site.proyecto, archivo: site.archivo, total}] : [],
    tabla,
    resumen: { jornadas: days.size, estaciones: hasRows ? 1 : 0, flujos: flowRows.length,
      hora_pico: peak?.hora || null, volumen_pico: peak?.total || 0,
      hora_maxima: peakHour, carga: cargo, porcentaje_carga: total && cargoKnown ? Math.round(1000 * cargo / total) / 10 : null },
  };
}


async function staticGetJSON(url) {
  const parsed = new URL(url, location.href);
  const sites = await allowedSites();
  if (parsed.pathname.endsWith('/api/sitios')) return sites;
  if (parsed.pathname.endsWith('/api/proyectos')) {
    const projects = new Map();
    for (const site of sites) {
      const files = [...(projects.get(site.proyecto)?.archivos || []), ...Object.keys(site.formats || {})];
      const archivos = [...new Set(files)];
      projects.set(site.proyecto, {nombre:site.proyecto, archivos, cantidad_archivos:archivos.length});
    }
    return [...projects.values()];
  }
  if (parsed.pathname.endsWith('/api/continuidad')) {
    const result = await secureJSON('/api/continuidad');
    const project = parsed.searchParams.get('proyecto');
    return project ? {...result, conexiones:result.conexiones.filter(x => x.origen.proyecto === project)} : result;
  }
  if (parsed.pathname.endsWith('/api/dashboard')) {
    const filters = staticFilters(parsed.searchParams);
    const visible = sites.filter(site => !filters.project || site.proyecto === filters.project);
    if (!filters.station) return {estaciones:visible.map(site => ({proyecto:site.proyecto, archivo:site.archivo,
      total:site.total || 0})), total:visible.reduce((sum,site) => sum + (site.total || 0),0)};
    const site = visible.find(site => site.proyecto + '|||' + site.archivo === filters.station);
    if (!site) throw Error('Estación no autorizada');
    return staticSnapshot(await secureBook(site, filters.format || site.archivo), site, filters);
  }
  throw Error('Consulta no disponible');
}

function csvBytes(snapshot) {
  const fields = ['fecha','hora',...snapshot.clases,'total'];
  const quote = value => '"' + String(value ?? '').replaceAll('"','""') + '"';
  const rows = [fields, ...snapshot.tabla.map(row => [shortDate(row.fecha),row.hora,
    ...snapshot.clases.map(cls => row.conteos[cls] || 0),row.total])];
  return new TextEncoder().encode('\ufeff' + rows.map(row => row.map(quote).join(',')).join('\r\n'));
}
function downloadBytes(bytes,name,type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([bytes],{type}));link.download=name;
  document.body.append(link);link.click();link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href),1000);
}
function crc32(data) {
  let crc=0xffffffff;
  for (const value of data) {crc^=value;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  return (crc^0xffffffff)>>>0;
}
function zipFiles(files) {
  const chunks=[],centers=[];let offset=0;
  const u16=(view,pos,value)=>view.setUint16(pos,value,true),u32=(view,pos,value)=>view.setUint32(pos,value,true);
  for (const [name,data] of files) {
    const filename=new TextEncoder().encode(name),crc=crc32(data);
    const local=new Uint8Array(30+filename.length),lv=new DataView(local.buffer);
    u32(lv,0,0x04034b50);u16(lv,4,20);u16(lv,6,0x800);u32(lv,14,crc);
    u32(lv,18,data.length);u32(lv,22,data.length);u16(lv,26,filename.length);local.set(filename,30);
    chunks.push(local,data);
    const center=new Uint8Array(46+filename.length),cv=new DataView(center.buffer);
    u32(cv,0,0x02014b50);u16(cv,4,20);u16(cv,6,20);u16(cv,8,0x800);
    u32(cv,16,crc);u32(cv,20,data.length);u32(cv,24,data.length);u16(cv,28,filename.length);
    u32(cv,42,offset);center.set(filename,46);centers.push(center);
    offset+=local.length+data.length;
  }
  const centralSize=centers.reduce((n,x)=>n+x.length,0);
  const end=new Uint8Array(22),view=new DataView(end.buffer);
  u32(view,0,0x06054b50);u16(view,8,files.length);u16(view,10,files.length);
  u32(view,12,centralSize);u32(view,16,offset);
  return new Blob([...chunks,...centers,end],{type:'application/zip'});
}
async function exportAll(event) {
  event.preventDefault();
  const site=(await allowedSites()).find(s => s.proyecto+'|||'+s.archivo === document.getElementById('station').value);
  if (!site) return;
  const files=[];
  for (const format of Object.keys(site.formats)) {
    const filters={project:site.proyecto,station:site.proyecto+'|||'+site.archivo,
      flows:[],noFlows:false,classes:[],noClasses:false,dateStart:'',dateEnd:'',granularity:'15min'};
    files.push([format.replace(/\.xlsx$/i,'')+'.csv',csvBytes(staticSnapshot(await secureBook(site,format),site,filters))]);
  }
  const blob=zipFiles(files),link=document.createElement('a');link.href=URL.createObjectURL(blob);
  link.download='aforos-formatos-completos.zip';document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
document.getElementById('global-export').addEventListener('click',event => {exportAll(event).catch(error => alert(error.message));});
document.getElementById('excel-links').addEventListener('click',event=>{
  const link=event.target.closest('[data-excel]');if(!link)return;event.preventDefault();
  allowedSites().then(sites=>{
    const site=sites.find(s=>s.proyecto+'|||'+s.archivo===document.getElementById('station').value);
    if(!site)throw Error('Estación no autorizada');
    return secureExcel(site,link.dataset.excel);
  }).then(bytes=>downloadBytes(bytes,link.dataset.excel,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))
    .catch(error=>alert(error.message));
});
document.getElementById('export').addEventListener('click',event => {
  event.preventDefault();if (!data?.tabla?.length) return;
  downloadBytes(csvBytes(data),'aforo-'+(document.getElementById('date').value||'fecha')+'.csv','text/csv;charset=utf-8');
});
