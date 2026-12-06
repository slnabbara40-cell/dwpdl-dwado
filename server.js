const http = require("http");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname); }
  catch { res.writeHead(400).end("Bad request"); return; }

  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const filePath = path.resolve(ROOT, relative);
  if (!filePath.startsWith(ROOT + path.sep) && filePath !== path.join(ROOT, "index.html")) {
    res.writeHead(403).end("Forbidden"); return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404, {"Content-Type":"text/plain; charset=utf-8"}).end("Not found"); return; }
    res.writeHead(200, {"Content-Type": MIME[path.extname(filePath)] || "application/octet-stream", "Cache-Control":"no-store"});
    res.end(data);
  });
});

const wss = new WebSocket.Server({ server, maxPayload: 16 * 1024, perMessageDeflate: false });
const players = new Map();
const blocks = new Map();
const WORLD_W = 2400, TILE = 32;
let nextId = 1;

const crystals = [
  {id:"c1",x:430,y:420},{id:"c2",x:760,y:365},{id:"c3",x:1120,y:420},
  {id:"c4",x:1510,y:330},{id:"c5",x:1900,y:410}
];

function send(ws, data) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}
function broadcast(data, exceptId = null) {
  const raw = JSON.stringify(data);
  for (const [id, p] of players) if (id !== exceptId && p.ws.readyState === WebSocket.OPEN) p.ws.send(raw);
}
function publicPlayer(p) {
  return {id:p.id,name:p.name,x:p.x,y:p.y,vx:p.vx,vy:p.vy,facing:p.facing,kit:p.kit};
}
function publicBlocks() { return [...blocks.entries()]; }
function validNumber(n) { return Number.isFinite(n) && Math.abs(n) < 100000; }

wss.on("connection", ws => {
  const id = String(nextId++);
  const p = {
    id, ws, name:`Player ${id}`, x:140, y:460, vx:0, vy:0, facing:1,
    kit:"Runner", inventory:{stone:12,metal:4,crystal:0}, collected:new Set()
  };
  players.set(id,p);

  send(ws,{type:"welcome",id,players:[...players.values()].map(publicPlayer),blocks:publicBlocks(),crystals});
  broadcast({type:"join",player:publicPlayer(p)},id);

  ws.on("message", raw => {
    let msg;
    try { msg=JSON.parse(raw.toString()); } catch { return; }
    if (!msg || typeof msg.type !== "string") return;

    if (msg.type === "hello") {
      p.name=String(msg.name || p.name).replace(/[<>]/g,"").slice(0,16);
      broadcast({type:"state",player:publicPlayer(p)});
      return;
    }

    if (msg.type === "kit" && ["Runner","Builder","Explorer"].includes(msg.kit)) {
      p.kit=msg.kit; broadcast({type:"state",player:publicPlayer(p)}); return;
    }

    if (msg.type === "state") {
      const s=msg.state || {};
      if (validNumber(s.x)) p.x=Math.max(0,Math.min(WORLD_W-24,s.x));
      if (validNumber(s.y)) p.y=Math.max(0,Math.min(900,s.y));
      if (validNumber(s.vx)) p.vx=Math.max(-500,Math.min(500,s.vx));
      if (validNumber(s.vy)) p.vy=Math.max(-1200,Math.min(1200,s.vy));
      p.facing=s.facing === -1 ? -1 : 1;
      broadcast({type:"state",player:publicPlayer(p)},id);
      // Crystal pickup is checked on the server to keep inventory consistent.
      for (const c of crystals) {
        if (p.collected.has(c.id)) continue;
        if (Math.abs((p.x+12)-c.x)<28 && Math.abs((p.y+22)-c.y)<34) {
          p.collected.add(c.id); p.inventory.crystal++;
          send(ws,{type:"collect",playerId:id,crystalId:c.id});
          send(ws,{type:"inventory",playerId:id,inventory:p.inventory});
        }
      }
      return;
    }

    if (msg.type === "block") {
      const now=Date.now();
      if (now-(p.lastBlock||0)<100) return;
      p.lastBlock=now;
      const gx=Math.floor(Number(msg.x)), gy=Math.floor(Number(msg.y));
      if (!Number.isInteger(gx)||!Number.isInteger(gy)||gx<0||gx>74||gy<0||gy>27) return;
      const px=gx*TILE+TILE/2, py=gy*TILE+TILE/2;
      if (Math.hypot(px-(p.x+12),py-(p.y+22))>210) return;
      const key=`${gx},${gy}`;
      if (msg.action==="break") {
        if (blocks.delete(key)) {
          p.inventory.stone++;
          send(ws,{type:"inventory",playerId:id,inventory:p.inventory});
        }
      } else if (msg.action==="place") {
        const material=msg.material==="metal"?"metal":"stone";
        if (blocks.has(key) || blocks.size>=700 || (p.inventory[material]||0)<=0) return;
        blocks.set(key,{material});
        p.inventory[material]--;
        send(ws,{type:"inventory",playerId:id,inventory:p.inventory});
      } else return;
      broadcast({type:"blocks",blocks:publicBlocks()});
    }
  });

  ws.on("close",()=>{players.delete(id);broadcast({type:"leave",id});});
  ws.on("error",err=>console.error("WebSocket error:",err.message));
});

server.listen(PORT,"0.0.0.0",()=>console.log(`BLOCK ARENA running on port ${PORT}`));
