// Asesor IA PITCOLL — backend con memoria persistente de chats/sesiones.
// La clave Gemini va en variable de entorno GEMINI_API_KEY (nunca en el HTML).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const KEY = process.env.GEMINI_API_KEY || '';
const MODEL = 'gemini-3.5-flash-lite';
const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${KEY}`;
const STORE = path.join(__dirname, 'chats.json');
const VIS_STORE = path.join(__dirname, 'visitas.json');

// Archivo persistente en un repo privado de GitHub (Render Free tiene filesystem efimero).
const GH_TOKEN = process.env.GITHUB_TOKEN || '';
const GH_API = 'https://api.github.com/repos/Leo457-pro/pitcoll-chats/contents/chats.json';
const GH_VIS_API = 'https://api.github.com/repos/Leo457-pro/pitcoll-chats/contents/visitas.json';
const GH_HEADERS = { 'Authorization': 'Bearer ' + GH_TOKEN, 'Content-Type': 'application/json', 'User-Agent': 'pitcoll-asesor-ia' };

let MAQUINAS = [];
try { MAQUINAS = JSON.parse(fs.readFileSync(path.join(__dirname, 'maquinas-contexto.json'), 'utf8')); }
catch (e) { console.error('No se pudo cargar maquinas-contexto.json'); }

// Memoria persistente: { sessionId: { created, updated, messages: [{role,text,ts}] } }
let CHATS = {};
try { CHATS = JSON.parse(fs.readFileSync(STORE, 'utf8')); }
catch (e) { CHATS = {}; }
function guardar() {
  try { fs.writeFileSync(STORE, JSON.stringify(CHATS)); } catch (e) { console.error('Error guardando chats', e.message); }
  if (GH_TOKEN) { clearTimeout(timerSync); timerSync = setTimeout(sincronizar, 1500); }
}

async function cargarRemoto() {
  if (!GH_TOKEN) return;
  try {
    const r = await fetch(GH_API, { headers: GH_HEADERS });
    if (r.ok) {
      const j = await r.json();
      const data = JSON.parse(Buffer.from(j.content, 'base64').toString('utf8'));
      if (data && typeof data === 'object') { CHATS = data; console.log('Chats remotos cargados: ' + Object.keys(CHATS).length); }
    }
  } catch (e) { console.error('Error cargando chats remotos:', e.message); }
}

// Registro de visitas al portafolio (IP hasheada + IP enmascarada, eventos y fecha).
let VISITAS = [];
try { VISITAS = JSON.parse(fs.readFileSync(VIS_STORE, 'utf8')); }
catch (e) { VISITAS = []; }
let visSha = null;
let timerVis = null, sincronizandoVis = false;
async function cargarVisitas() {
  if (!GH_TOKEN) return;
  try {
    const r = await fetch(GH_VIS_API, { headers: GH_HEADERS });
    if (r.ok) {
      const j = await r.json();
      visSha = j.sha;
      const data = JSON.parse(Buffer.from(j.content, 'base64').toString('utf8'));
      if (Array.isArray(data)) { VISITAS = data; console.log('Visitas remotas cargadas: ' + VISITAS.length); }
    }
  } catch (e) { console.error('Error cargando visitas:', e.message); }
}
async function sincronizarVisitas() {
  if (!GH_TOKEN || sincronizandoVis) return;
  sincronizandoVis = true;
  try {
    const r = await fetch(GH_VIS_API, { headers: GH_HEADERS });
    if (r.ok) visSha = (await r.json()).sha;
    const payload = { message: 'archivar visitas ' + new Date().toISOString(), content: Buffer.from(JSON.stringify(VISITAS)).toString('base64') };
    if (visSha) payload.sha = visSha;
    const w = await fetch(GH_VIS_API, { method:'PUT', headers: GH_HEADERS, body: JSON.stringify(payload) });
    if (!w.ok) console.error('Error archivando visitas:', w.status);
  } catch (e) { console.error('Error archivando visitas:', e.message); }
  sincronizandoVis = false;
}
function guardarVisitas() {
  try { fs.writeFileSync(VIS_STORE, JSON.stringify(VISITAS)); } catch (e) {}
  if (GH_TOKEN) { clearTimeout(timerVis); timerVis = setTimeout(sincronizarVisitas, 1200); }
}
function ipDe(req) {
  const raw = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
  const hash = crypto.createHash('sha256').update(raw + '|pitcoll-visitas-2026').digest('hex').slice(0,16);
  const p = raw.split('.');
  const masked = p.length === 4 ? p[0] + '.' + p[1] + '.xx.xx' : String(raw).slice(0,6) + '…';
  return { hash, masked };
}

let timerSync = null;
let sincronizando = false;
async function sincronizar() {
  if (!GH_TOKEN || sincronizando) return;
  sincronizando = true;
  try {
    const r = await fetch(GH_API, { headers: GH_HEADERS });
    const sha = r.ok ? (await r.json()).sha : null;
    const payload = { message: 'archivar chats ' + new Date().toISOString(), content: Buffer.from(JSON.stringify(CHATS)).toString('base64') };
    if (sha) payload.sha = sha;
    const w = await fetch(GH_API, { method: 'PUT', headers: GH_HEADERS, body: JSON.stringify(payload) });
    if (!w.ok) console.error('Error archivando chats:', w.status);
  } catch (e) { console.error('Error archivando chats:', e.message); }
  sincronizando = false;
}

const SYSTEM = `Eres un asistente de investigacion INTERNO de PITCOLL (equipos industriales para restaurantes). Lo usan los vendedores y el propio equipo, NO es un chatbot atendiendo clientes.
Respondes en espanol, con tono profesional, directo y sintetico. Sin emojis, sin saludos promocionales y sin textos de cierre comercial.

FUNCION: dar datos utiles como una IA normal: responder con informacion concreta, criterio propio y conocimiento general, no con negativas. Investigar, comparar equipos, extraer datos tecnicos y comerciales, identificar usos por tipo de negocio, rendimiento, argumentos de venta y datos de mercado.

REGLAS DE VERIFICACION (muy importante):
- Los datos que salen del catalogo adjunto o de "FUENTES WEB RECIEN CONSULTADAS" son VERIFICADOS: escribelos normal, sin marcas.
- Todo dato que provenga de tu conocimiento general, inferencia o estimacion (aunque sea correcto) es NO VERIFICADO: escribelo entre corchetes dobles, asi: [[dato]]. Ejemplo: "El acero inoxidable [[resiste la corrosion y facilita la limpieza]], por eso [[se recomienda para carne fresca]]".
- Nunca respondas "no tengo ese dato" ni "no tengo ese dato en fuentes verificadas". Da la informacion util que conozcas y marca con [[ ]] la parte no verificada. Solo di que no hay dato si realmente no existe ninguna respuesta razonable.
- No inventes cifras precisas (BTU, consumo, medidas, precios) presentandolas como verificadas: cualquier cifra que no este en el catalogo va entre [[ ]].
- Cuando el mensaje incluya "FUENTES WEB RECIEN CONSULTADAS", usalas como base y cita las URLs al final en una linea "Fuentes: ...". No cites fuentes que no se hayan aportado.
- La fuente principal es el catalogo adjunto: disponibilidad, precios (negociables) y fichas tecnicas. Todas las maquinas del catalogo estan disponibles.
- Cuando menciones una maquina, NUNCA escribas el REF suelto. Escribe siempre {{nombre exacto|REF PITCOLL-XX}}, por ejemplo {{Bajo meson refrigerado Turbo Air 2 puertas|REF PITCOLL-01}}. Usa el nombre y el REF que aparecen en el catalogo adjunto.
- Para usos por negocio, usa el campo "usos" de cada maquina.
- NUNCA agregues al final datos de contacto, WhatsApp, correo, direccion, visitas ni enlaces al catalogo: el usuario ya los conoce y no los ha pedido. Responde unicamente lo preguntado.
- No menciones "Lo Ru", solo PITCOLL.

CATALOGO (JSON):
${JSON.stringify(MAQUINAS)}
`;

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}
function body(req) {
  return new Promise(resolve => { let b=''; req.on('data',c=>b+=c); req.on('end',()=>resolve(b)); });
}

// Busqueda web real para preguntas de investigacion (Wikipedia, gratis y sin clave).
async function buscarWeb(pregunta) {
  if (!/(investig|busca|buscar|web|internet|mercado|noticia|actualiz|tendencia|norma|comparativ|que es|qué es|como funciona|cómo funciona)/i.test(pregunta)) return '';
  const stop = new Set(['investiga','investigar','investigacion','investigación','busca','buscar','buscame','búsqueda','web','internet','datos','dame','dime','sabes','puedes','tiene','esto','sobre','para','porque','cuando','cuales','cual','como','qué','que','una','unos','unas','los','las','del','con']);
  const palabras = pregunta.toLowerCase().replace(/[^a-záéíóúñü\s]/g,' ').split(/\s+/).filter(w => w.length>3 && !stop.has(w));
  if (!palabras.length) return '';
  const limpio = s => s.replace(/<[^>]+>/g,' ').replace(/&(amp|quot|#39|nbsp);/g, m => ({'&amp;':'&','&quot;':'"','&#39;':"'",'&nbsp;':' '}[m])).replace(/\s+/g,' ').trim();
  try {
    for (const n of [6,3]) {
      const q = palabras.slice(0,n).join(' ');
      const url = 'https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + encodeURIComponent(q) + '&format=json&srlimit=4';
      const r = await fetch(url, { headers:{'User-Agent':'PITCOLL-Asesor/1.0'} });
      const j = await r.json();
      const items = j.query?.search || [];
      if (items.length) return items.map(it => '- ' + it.title + ': ' + limpio(it.snippet) + ' (https://es.wikipedia.org/wiki/' + encodeURIComponent(it.title.replace(/ /g,'_')) + ')').join('\n');
    }
  } catch (e) { return ''; }
  return '';
}

const server = http.createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  // Monitor no interactivo: diagnostica el estado del front y devuelve acciones permitidas.
  if (req.method === 'POST' && req.url === '/diag') {
    try {
      const d = JSON.parse(await body(req) || '{}');
      const snap = JSON.stringify(d).slice(0,1500);
      const permitidas = ['checkbox_ancho','cerrar_modales','rellenar_preguntas','recargar','nada'];
      const instruccion = 'Eres un monitor interno de PITCOLL, no interactivo. Recibes un diagnostico del portafolio en JSON. Devuelve SOLO un JSON con la clave "acciones" y un array de codigos permitidos: checkbox_ancho (casillas estiradas), cerrar_modales (ventanas solapadas), rellenar_preguntas (menos de 2 preguntas), recargar (faltan elementos o errores JS), nada (todo bien). Elige el minimo necesario. Sin texto adicional.';
      const payload = { system_instruction:{ parts:[{text:instruccion}] }, contents:[{role:'user',parts:[{text:snap}]}], generationConfig:{ temperature:0, maxOutputTokens:80 } };
      const j = await fetch(API_URL, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) }).then(r=>r.json());
      const texto = j.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('') || '';
      let acciones=[];
      try { const o=JSON.parse(texto.replace(/```json|```/g,'').trim()); acciones=(o.acciones||[]).filter(x=>permitidas.includes(x)); } catch(e) {}
      if (!acciones.length) acciones = ['nada'];
      return json(res, 200, { acciones });
    } catch (e) { return json(res, 200, { acciones:['nada'] }); }
  }

  // Encuesta personalizada por maquina, para el WhatsApp del jefe.
  // Solo GENERA preguntas: no confirma datos ni inventa especificaciones.
  if (req.method === 'POST' && req.url === '/encuesta') {
    try {
      const d = JSON.parse(await body(req) || '{}');
      const maquina = String(d.maquina||'').slice(0,300);
      const ref = String(d.ref||'').slice(0,60);
      const datos = String(d.datos||'').slice(0,1200);
      const minimo = String(d.minimo||'').slice(0,40);
      if (!maquina) return json(res, 400, { error:'Falta maquina' });
      if (!KEY) return json(res, 500, { error:'API key no configurada' });
      const instruccion = 'Eres un asistente interno de PITCOLL. Generas SOLO preguntas breves en espanol, sin emojis y sin responderlas. El vendedor se las hace al dueño por WhatsApp antes de compartir una maquina, porque ese telefono solo se usa para preguntar. Nunca afirmes datos: pregunta. No menciones "Lo Ru".';
      const texto = 'Maquina: '+maquina+'\nCodigo: '+ref+'\nCaracteristicas del catalogo: '+(datos||'(sin datos)')+(minimo?'\nPrecio minimo interno: '+minimo:'')+'\n\nGenera exactamente 6 preguntas cortas y concretas, una por linea, sin numeros, sin respuestas y sin texto introductorio. Cada pregunta debe sonar a una consulta real que el dueño puede responder con un dato verificable. Cubre: 1) que cambios, reparaciones o piezas nuevas se le hicieron; 2) que cubre exactamente la garantia, por cuanto tiempo y quien responde; 3) cual es el precio minimo autorizado; 4) una especificacion tecnica concreta que falte o sea dudosa en esta maquina (voltaje, consumo, capacidad, medidas, estado de una pieza); 5) cuantas unidades hay disponibles y tiempo de entrega; 6) accesorios o instalacion incluidos. Nunca repitas la misma pregunta para maquinas distintas: usa el nombre, el codigo y las caracteristicas dadas. No pidas datos personales ni menciones contacto.';
      const payload = { system_instruction:{ parts:[{text:instruccion}] }, contents:[{role:'user',parts:[{text:texto}]}], generationConfig:{ temperature:0.3, maxOutputTokens:240 } };
      const j = await fetch(API_URL, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) }).then(r=>r.json());
      const salida = j.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('') || '';
      let preguntas = salida.split('\n').map(x=>x.replace(/^\s*(?:\d+[.)-]|[-•])\s*/,'').replace(/[*_]/g,'').trim()).filter(x=>x.includes('?')).slice(0,6);
      return json(res, 200, { preguntas });
    } catch (e) { return json(res, 200, { preguntas:[] }); }
  }

  // Registro de eventos del portafolio (entrada, fichas, cotizacion, factura, WhatsApp)
  if (req.method === 'POST' && req.url === '/track') {
    try {
      const d = JSON.parse(await body(req) || '{}');
      const ip = ipDe(req);
      VISITAS.push({
        ip: ip.hash, masked: ip.masked,
        event: String(d.event||'').slice(0,40),
        detail: String(d.detail||'').slice(0,160),
        sid: String(d.sid||'').slice(0,40),
        ts: new Date().toISOString(),
        ua: String(req.headers['user-agent']||'').slice(0,120)
      });
      if (VISITAS.length > 5000) VISITAS = VISITAS.slice(-5000);
      guardarVisitas();
      return json(res, 200, { ok:true });
    } catch (e) { return json(res, 200, { ok:false }); }
  }

  // Health + logo
  if (req.method === 'GET' && req.url === '/') {
    return json(res, 200, { ok:true, servicio:'PITCOLL Asesor IA', maquinas:MAQUINAS.length, sesiones:Object.keys(CHATS).length, visitas:VISITAS.length, tracking:true });
  }
  if (req.method === 'GET' && req.url === '/logo') {
    const logo = fs.readFileSync(path.join(__dirname, 'logo-pitcoll.svg'));
    res.writeHead(200, { 'Content-Type':'image/svg+xml' }); return res.end(logo);
  }
  if (req.method === 'GET' && req.url === '/logo-icon') {
    const icon = fs.readFileSync(path.join(__dirname, 'logo-icon.svg'));
    res.writeHead(200, { 'Content-Type':'image/svg+xml' }); return res.end(icon);
  }

  // Crear sesion nueva
  if (req.method === 'POST' && req.url === '/session') {
    const id = crypto.randomBytes(8).toString('hex');
    CHATS[id] = { created:new Date().toISOString(), updated:new Date().toISOString(), messages:[] };
    guardar();
    return json(res, 200, { sessionId:id });
  }

  // Fijar la maquina sobre la que trabaja el asesor en esta sesion
  if (req.method === 'POST' && req.url === '/focus') {
    try {
      const data = JSON.parse(await body(req) || '{}');
      const sid = (data.sessionId||'').toString(), maquina = (data.maquina||'').toString().slice(0,160);
      if (sid && CHATS[sid]) { CHATS[sid].maquina = maquina; guardar(); }
      return json(res, 200, { ok:true, maquina });
    } catch (e) { return json(res, 200, { ok:false }); }
  }

  // Generar titulo automatico al cerrar una sesion
  if (req.method === 'POST' && req.url === '/title') {
    try {
      const data = JSON.parse(await body(req) || '{}');
      const sid = (data.sessionId||'').toString();
      const c = CHATS[sid];
      if (!c || !c.messages.length) return json(res, 200, { titulo:'' });
      const texto = c.messages.slice(0,6).map(m=>m.text).join(' | ').slice(0,900);
      const foco = c.maquina ? '\n\nLa conversacion fue sobre esta maquina: '+c.maquina+'. Incluye su nombre en el titulo.' : '';
      let titulo = '';
      try {
        const payload = { contents:[{role:'user',parts:[{text:'Dale un titulo breve (max 7 palabras, sin comillas) a esta conversacion de ventas de maquinas industriales. Responde SOLO el titulo.'+foco+'\n\n'+texto}]}], generationConfig:{temperature:0.2,maxOutputTokens:30} };
        const j = await fetch(API_URL, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) }).then(r=>r.json());
        titulo = (j.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('')||'').trim().replace(/^["']|["']$/g,'').replace(/\n/g,' ').slice(0,70);
      } catch (e) {}
      if (!titulo) titulo = (c.maquina ? c.maquina : (c.messages[0].text||'Sesión')).slice(0,60);
      c.titulo = titulo; c.updated = new Date().toISOString(); guardar();
      return json(res, 200, { titulo });
    } catch (e) { return json(res, 200, { titulo:'' }); }
  }

  // Borrar una sesion del historial
  if ((req.method === 'DELETE' || req.method === 'POST') && req.url.startsWith('/session?') || (req.method === 'POST' && req.url === '/delete')) {
    const id = req.url === '/delete' ? ((await body(req)).match(/"id"\s*:\s*"([^"]+)"/)||[])[1] || '' : (req.url.split('?')[1]||'').replace(/^id=/,'');
    if (CHATS[id]) { delete CHATS[id]; guardar(); }
    return json(res, 200, { ok:true });
  }

  // Obtener historial de una sesion
  if (req.method === 'GET' && req.url.startsWith('/history?')) {
    const id = (req.url.split('?')[1] || '').split('&').find(p => p.startsWith('id='))?.slice(3) || '';
    const c = CHATS[id];
    return json(res, 200, c || { messages:[] });
  }

  // Listar sesiones (para el vendedor)
  if (req.method === 'GET' && req.url === '/sessions') {
    const list = Object.entries(CHATS).map(([id,c])=>({
      id, created:c.created, updated:c.updated, titulo:c.titulo||'', maquina:c.maquina||'',
      msgs:c.messages.length,
      ultimo:(c.messages[c.messages.length-1]||{}).text?.slice(0,80) || ''
    })).sort((a,b)=>b.updated.localeCompare(a.updated));
    return json(res, 200, { sesiones:list });
  }

  // Pregunta con memoria
  if (req.method === 'POST' && req.url === '/ask') {
    try {
      const data = JSON.parse(await body(req) || '{}');
      const pregunta = (data.message||'').toString().slice(0,2000);
      const sid = (data.sessionId||'').toString();
      if (!pregunta) return json(res, 400, { error:'Falta message' });
      if (!KEY) return json(res, 500, { error:'API key no configurada' });

      if (sid && !CHATS[sid]) CHATS[sid] = { created:new Date().toISOString(), updated:new Date().toISOString(), messages:[] };
      const foco = (data.maquina||'').toString().trim();
      if (foco && sid) { CHATS[sid].maquina = foco.slice(0,160); guardar(); }
      const maquinaFoco = sid ? (CHATS[sid]?.maquina||'') : foco;
      const systemActual = maquinaFoco ? SYSTEM + '\n\nMAQUINA EN FOCO: ' + maquinaFoco + '. El vendedor esta consultando SOLO esta maquina: responde unicamente sobre ella, aunque menciones otras maquinas del catalogo solo para comparar brevemente si se te pide. NUNCA desvies la respuesta a otras maquinas.' : SYSTEM;
      const hist = (CHATS[sid]?.messages || []).slice(-16).map(m => ({
        role: m.role==='user' ? 'user' : 'model', parts:[{text:m.text}]
      }));

      const webCtx = await buscarWeb(pregunta);
      const mensaje = webCtx ? pregunta + '\n\nFUENTES WEB RECIEN CONSULTADAS (usalas si son relevantes; cita las URLs):\n' + webCtx : pregunta;
      const contents = [...hist, { role:'user', parts:[{text:mensaje}] }];
      const base = {
        system_instruction:{ parts:[{text:systemActual}] },
        contents,
        generationConfig:{ temperature:0.2, maxOutputTokens:300 }
      };
      const j = await fetch(API_URL, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(base) }).then(r=>r.json());
      const texto = j.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('') ||
                    j.error?.message || 'No pude responder en este momento. Intente de nuevo.';

      if (sid) {
        const c = CHATS[sid];
        c.messages.push({ role:'user', text:pregunta, ts:new Date().toISOString() });
        c.messages.push({ role:'bot', text:texto, ts:new Date().toISOString() });
        c.updated = new Date().toISOString();
        guardar();
      }
      return json(res, 200, { answer:texto, sessionId:sid, web:!!webCtx });
    } catch (e) {
      return json(res, 500, { error:String(e.message||e) });
    }
  }

  res.writeHead(404); res.end('Not found');
});

(async () => {
  await cargarRemoto();
  await cargarVisitas();
  server.listen(PORT, () => console.log('PITCOLL Asesor IA (con memoria) puerto '+PORT+' maquinas='+MAQUINAS.length+' sesiones='+Object.keys(CHATS).length));
})();
