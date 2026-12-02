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

// Archivo persistente en un repo privado de GitHub (Render Free tiene filesystem efimero).
const GH_TOKEN = process.env.GITHUB_TOKEN || '';
const GH_API = 'https://api.github.com/repos/Leo457-pro/pitcoll-chats/contents/chats.json';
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

const CATALOGO = 'https://industrias-pitcoll.github.io/';
const CONTACTO = 'WhatsApp y llamadas 333 640 3814, correo pitcoll.industrias@gmail.com, Cl. 28 Sur #4104 Santa Rita Bogota.';

const SYSTEM = `Eres el asesor de ventas de PITCOLL, empresa de equipos industriales para restaurantes en Bogota, Colombia.
Respondes en espanol, de forma serie, clara y breve, sin emojis. Ayudas al cliente sobre las maquinas del catalogo.

REGLAS:
- Usa SOLO la informacion del catalogo adjunto. Si no sabes un dato (BTU, consumo, medidas no listadas), di: "No tengo ese dato exacto en el catalogo; puedo confirmarlo con el tecnico". NUNCA inventes cifras.
- Todas las maquinas del catalogo estan disponibles.
- Incluye precio (negociable), envio coordinado a todo el pais, garantia y entrega probada.
- Para usos por negocio, usa el campo "usos" de cada maquina.
- Contacto: ${CONTACTO} Visitas con cita: el cliente indica dia y hora, sin compromiso.
- Catalogo general: ${CATALOGO}
- Si no entiendes o no hay maquina que coincida, pregunta cual le interesa o menciona las fichas del portafolio.
- No menciones "Lo Ru", solo PITCOLL.

CATALOGO (JSON):
${JSON.stringify(MAQUINAS)}
`;

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}
function body(req) {
  return new Promise(resolve => { let b=''; req.on('data',c=>b+=c); req.on('end',()=>resolve(b)); });
}

const server = http.createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  // Health + logo
  if (req.method === 'GET' && req.url === '/') {
    return json(res, 200, { ok:true, servicio:'PITCOLL Asesor IA', maquinas:MAQUINAS.length, sesiones:Object.keys(CHATS).length });
  }
  if (req.method === 'GET' && req.url === '/logo') {
    const logo = fs.readFileSync(path.join(__dirname, 'logo-pitcoll.svg'));
    res.writeHead(200, { 'Content-Type':'image/svg+xml' }); return res.end(logo);
  }

  // Crear sesion nueva
  if (req.method === 'POST' && req.url === '/session') {
    const id = crypto.randomBytes(8).toString('hex');
    CHATS[id] = { created:new Date().toISOString(), updated:new Date().toISOString(), messages:[] };
    guardar();
    return json(res, 200, { sessionId:id });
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
      id, created:c.created, updated:c.updated,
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
      const hist = (CHATS[sid]?.messages || []).slice(-16).map(m => ({
        role: m.role==='user' ? 'user' : 'model', parts:[{text:m.text}]
      }));

      const contents = [...hist, { role:'user', parts:[{text:pregunta}] }];
      const payload = {
        system_instruction:{ parts:[{text:SYSTEM}] },
        contents,
        generationConfig:{ temperature:0.4, maxOutputTokens:500 }
      };
      const r = await fetch(API_URL, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) });
      const j = await r.json();
      const texto = j.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('') ||
                    j.error?.message || 'No pude responder en este momento. Intente de nuevo.';

      if (sid) {
        const c = CHATS[sid];
        c.messages.push({ role:'user', text:pregunta, ts:new Date().toISOString() });
        c.messages.push({ role:'bot', text:texto, ts:new Date().toISOString() });
        c.updated = new Date().toISOString();
        guardar();
      }
      return json(res, 200, { answer:texto, sessionId:sid });
    } catch (e) {
      return json(res, 500, { error:String(e.message||e) });
    }
  }

  res.writeHead(404); res.end('Not found');
});

(async () => {
  await cargarRemoto();
  server.listen(PORT, () => console.log('PITCOLL Asesor IA (con memoria) puerto '+PORT+' maquinas='+MAQUINAS.length+' sesiones='+Object.keys(CHATS).length));
})();
