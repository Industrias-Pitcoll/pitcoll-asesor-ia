// Asesor IA PITCOLL — backend para el portafolio privado.
// La clave Gemini va en variable de entorno GEMINI_API_KEY (nunca en el HTML).
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const KEY = process.env.GEMINI_API_KEY || '';
const MODEL = 'gemini-3.5-flash-lite';
const URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${KEY}`;

// Contexto del catalogo (33 maquinas) se carga desde maquinas-contexto.json
let MAQUINAS = [];
try { MAQUINAS = JSON.parse(fs.readFileSync(path.join(__dirname, 'maquinas-contexto.json'), 'utf8')); }
catch (e) { console.error('No se pudo cargar maquinas-contexto.json'); }

const CATALOGO = 'https://industrias-pitcoll.github.io/';
const CONTACTO = 'WhatsApp y llamadas 333 640 3814, correo pitcoll.industrias@gmail.com, Cl. 28 Sur #4104 Santa Rita Bogota.';

const SYSTEM = `Eres el asesor de ventas de PITCOLL, empresa de equipos industriales para restaurantes en Bogota, Colombia.
Respondes en espanol, de forma serie, clara y breve, sin emojis. Ayudas al cliente sobre las maquinAS del catalogo.

REGLAS:
- Usa SOLO la informacion del catalogo adjunto. Si no sabes un dato (por ejemplo BTU, consumo exacto, medidas no listadas), di honestamente: "No tengo ese dato exacto en el catalogo; puedo confirmarlo con el tecnico". NUNCA inventes cifras.
- Siempre menciona si la maquina esta disponible: TODAS las del catalogo estan disponibles (salvo las vendidas, que no aparecen aqui).
- Incluye precio (negociable), envio coordinado a todo el pais, garantia y entrega probada.
- Para preguntas de uso por negocio, usa el campo "usos" de cada maquina.
- Si preguntan por contacto o visita: ${CONTACTO} Visitas con cita: el cliente indica dia y hora, sin compromiso.
- Si preguntan por el catalogo general: ${CATALOGO}
- Si no entiendes o no hay maquina que coincida, pregunta cual maquina le interesa o menciona que puede ver las 33 fichas en el portafolio.
- No menciones "Lo Ru", solo PITCOLL. No uses WhatsApp en el texto salvo el numero de contacto permitido.

CATALOGO (JSON):
${JSON.stringify(MAQUINAS)}
`;

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

const server = http.createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, servicio: 'PITCOLL Asesor IA', maquinas: MAQUINAS.length }));
  }

  if (req.method === 'POST' && req.url === '/ask') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', async () => {
      try {
        const data = JSON.parse(body || '{}');
        const pregunta = (data.message || '').toString().slice(0, 2000);
        if (!pregunta) { res.writeHead(400); return res.end(JSON.stringify({ error: 'Falta message' })); }
        if (!KEY) { res.writeHead(500); return res.end(JSON.stringify({ error: 'API key no configurada' })); }

        const payload = {
          system_instruction: { parts: [{ text: SYSTEM }] },
          contents: [{ role: 'user', parts: [{ text: pregunta }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 500 }
        };
        const r = await fetch(URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const j = await r.json();
        const texto = j.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') ||
                      j.error?.message || 'No pude responder en este momento. Intente de nuevo.';
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ answer: texto }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: String(e.message || e) }));
      }
    });
    return;
  }

  res.writeHead(404); res.end('Not found');
});

server.listen(PORT, () => console.log('PITCOLL Asesor IA en puerto ' + PORT + ' con ' + MAQUINAS.length + ' maquinas'));
