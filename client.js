(() => {
"use strict";
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const TILE = 32, WORLD_W = 2400, FLOOR_Y = 544;
let W=innerWidth,H=innerHeight,dpr=1,cameraX=0,cameraY=0;
function resize(){
  dpr=Math.min(devicePixelRatio||1,2); W=innerWidth; H=innerHeight;
  canvas.width=Math.floor(W*dpr); canvas.height=Math.floor(H*dpr);
  canvas.style.width=W+"px"; canvas.style.height=H+"px";
  ctx.setTransform(dpr,0,0,dpr,0,0);
}
addEventListener("resize",resize); resize();

const $=id=>document.getElementById(id);
const players=new Map(), blocks=new Map(), crystals=new Map();
let socket=null,myId=null,joined=false,selectedKit="Runner",selectedSlot=0;
let inventory={stone:12,metal:4,crystal:0};
const keys=Object.create(null);
const me={x:140,y:300,vx:0,vy:0,w:24,h:44,facing:1,grounded:false,score:0,name:"You"};
let lastSend=0,lastTime=0,toastUntil=0,toastText="",animTime=0;
const kits={Runner:{speed:300,jump:570},Builder:{speed:255,jump:550},Explorer:{speed:265,jump:650}};
function send(data){if(socket&&socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify(data));}
function setStatus(s,ok=false){$("status").textContent=s;$("dot").style.background=ok?"#69c99a":"#d2a45d";}
function toast(s){toastText=s;toastUntil=performance.now()+1800;}
function connect(){
 const protocol=location.protocol==="https:"?"wss:":"ws:";
 socket=new WebSocket(`${protocol}//${location.host}`);
 socket.onopen=()=>{setStatus("ONLINE",true);send({type:"hello",name:$("playerName").value.trim()||"Player"});send({type:"kit",kit:selectedKit});};
 socket.onclose=()=>setStatus("OFFLINE"); socket.onerror=()=>setStatus("CONNECTION ERROR");
 socket.onmessage=e=>{
  let m;try{m=JSON.parse(e.data)}catch{return;}
  if(m.type==="welcome"){
   myId=m.id;players.clear();(m.players||[]).forEach(p=>{if(p.id!==myId)players.set(p.id,{...p,renderX:p.x,renderY:p.y});});
   blocks.clear();(m.blocks||[]).forEach(([k,v])=>blocks.set(k,v));
   crystals.clear();(m.crystals||[]).forEach(c=>crystals.set(c.id,c));
  }
  if(m.type==="join"&&m.player&&m.player.id!==myId)players.set(m.player.id,{...m.player,renderX:m.player.x,renderY:m.player.y});
  if(m.type==="state"&&m.player&&m.player.id!==myId){
   const old=players.get(m.player.id)||{};players.set(m.player.id,{...old,...m.player,targetX:m.player.x,targetY:m.player.y});
  }
  if(m.type==="leave")players.delete(m.id);
  if(m.type==="blocks"){blocks.clear();(m.blocks||[]).forEach(([k,v])=>blocks.set(k,v));}
  if(m.type==="crystals"){crystals.clear();(m.crystals||[]).forEach(c=>crystals.set(c.id,c));}
  if(m.type==="inventory"&&m.playerId===myId){inventory={...inventory,...m.inventory};updateInventory();}
  if(m.type==="collect"&&m.playerId===myId){inventory.crystal=(inventory.crystal||0)+1;me.score++;updateInventory();toast("ENERGY CRYSTAL +1");}
 };
}
function chooseKit(k){if(!kits[k])return;selectedKit=k;document.querySelectorAll(".kit").forEach(b=>b.classList.toggle("active",b.dataset.kit===k));send({type:"kit",kit:k});}
document.querySelectorAll(".kit").forEach(b=>b.addEventListener("click",()=>chooseKit(b.dataset.kit)));
$("joinButton").onclick=()=>{if(joined)return;joined=true;$("overlay").style.display="none";connect();};
addEventListener("keydown",e=>{
 const k=e.key.toLowerCase();keys[k]=true;
 if([" ","arrowup","arrowdown","arrowleft","arrowright"].includes(k))e.preventDefault();
 if(k==="i")$("inventoryFull").classList.toggle("open");
 if(k==="escape")$("inventoryFull").classList.remove("open");
 if("12345".includes(k)){selectedSlot=Number(k)-1;updateSlots();}
 if(k==="e")editBlock("break");
 if(k===" "||k==="w"||k==="arrowup"){if(me.grounded){me.vy=-kits[selectedKit].jump;me.grounded=false;}}
});
addEventListener("keyup",e=>keys[e.key.toLowerCase()]=false);
$("closeInventory").onclick=()=>$("inventoryFull").classList.remove("open");
document.querySelectorAll(".slot").forEach(b=>b.onclick=()=>{selectedSlot=Number(b.dataset.slot);updateSlots();});
canvas.addEventListener("contextmenu",e=>e.preventDefault());
canvas.addEventListener("mousedown",e=>{if(!joined||!myId)return;if(e.button===2)editBlock("place");});
let mouse={x:0,y:0};canvas.addEventListener("mousemove",e=>{mouse.x=e.clientX;mouse.y=e.clientY;});
function updateSlots(){document.querySelectorAll(".slot").forEach(b=>b.classList.toggle("selected",Number(b.dataset.slot)===selectedSlot));}
function updateInventory(){
 $("stoneCount").textContent=inventory.stone||0;$("metalCount").textContent=inventory.metal||0;$("crystalCount").textContent=inventory.crystal||0;
 $("invStone").textContent=inventory.stone||0;$("invMetal").textContent=inventory.metal||0;$("invCrystal").textContent=inventory.crystal||0;
 $("crystals").textContent=inventory.crystal||0;$("blockCount").textContent=(inventory.stone||0)+(inventory.metal||0);
 $("progress").style.width=Math.min(100,(inventory.crystal||0)*20)+"%";$("objectiveText").textContent=`${inventory.crystal||0} / 5 crystals collected`;
}
function editBlock(action){
 if(!joined)return;
 const wx=mouse.x+cameraX,wy=mouse.y+cameraY;
 const gx=Math.floor(wx/TILE),gy=Math.floor(wy/TILE);
 if(Math.abs(wx-(me.x+me.w/2))>190||Math.abs(wy-(me.y+me.h/2))>190){toast("TOO FAR AWAY");return;}
 if(action==="place"&&selectedSlot>1){toast("SELECT A BUILD BLOCK");return;}
 send({type:"block",action,x:gx,y:gy,material:selectedSlot===1?"metal":"stone"});
}
function rectsOverlap(a,b){return a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;}
function blockAt(px,py){return blocks.get(`${Math.floor(px/TILE)},${Math.floor(py/TILE)}`);}
function moveAndCollide(dt){
 const kit=kits[selectedKit];let dir=(keys.d||keys.arrowright?1:0)-(keys.a||keys.arrowleft?1:0);
 me.vx=dir*kit.speed;if(dir)me.facing=dir;
 me.x+=me.vx*dt;me.x=Math.max(0,Math.min(WORLD_W-me.w,me.x));
 // Horizontal collision
 for(const [key] of blocks){const [gx,gy]=key.split(",").map(Number),b={x:gx*TILE,y:gy*TILE,w:TILE,h:TILE};if(rectsOverlap(me,b)){if(me.vx>0)me.x=b.x-me.w;else if(me.vx<0)me.x=b.x+b.w;}}
 me.vy+=1550*dt;me.y+=me.vy*dt;me.grounded=false;
 if(me.y+me.h>=FLOOR_Y){me.y=FLOOR_Y-me.h;me.vy=0;me.grounded=true;}
 for(const [key] of blocks){const [gx,gy]=key.split(",").map(Number),b={x:gx*TILE,y:gy*TILE,w:TILE,h:TILE};if(rectsOverlap(me,b)){if(me.vy>0){me.y=b.y-me.h;me.vy=0;me.grounded=true;}else if(me.vy<0){me.y=b.y+b.h;me.vy=0;}}}
}
function update(dt,t){
 animTime=t/1000;
 if(!joined||!myId)return;
 moveAndCollide(dt);
 if(t-lastSend>50){send({type:"state",state:{x:me.x,y:me.y,vx:me.vx,vy:me.vy,facing:me.facing,grounded:me.grounded}});lastSend=t;}
 for(const p of players.values()){
  if(p.targetX!==undefined){p.renderX+=(p.targetX-p.renderX)*Math.min(1,dt*14);p.renderY+=(p.targetY-p.renderY)*Math.min(1,dt*14);}
 }
 cameraX+=(Math.max(0,Math.min(WORLD_W-W,me.x-W*.42))-cameraX)*Math.min(1,dt*7);
 cameraY+=(Math.max(0,Math.min(120,me.y-H*.55))-cameraY)*Math.min(1,dt*5);
}
function drawTerrain(){
 const sky=ctx.createLinearGradient(0,0,0,H);sky.addColorStop(0,"#172b38");sky.addColorStop(.65,"#34434a");sky.addColorStop(1,"#151e25");ctx.fillStyle=sky;ctx.fillRect(0,0,W,H);
 // distant industrial silhouettes
 ctx.save();ctx.translate(-cameraX*.18,-cameraY*.15);
 for(let i=0;i<15;i++){let x=i*210-50;let h=100+(i*73%115);ctx.fillStyle=i%2?"#26343b":"#202e36";ctx.fillRect(x,FLOOR_Y-h,110,h);ctx.fillStyle="#c49b5b22";for(let y=FLOOR_Y-h+18;y<FLOOR_Y-10;y+=25)ctx.fillRect(x+14,y,8,4);}
 ctx.restore();
 ctx.save();ctx.translate(-cameraX,-cameraY);
 ctx.fillStyle="#252e34";ctx.fillRect(0,FLOOR_Y,WORLD_W,300);
 for(let x=Math.floor(cameraX/TILE)*TILE;x<cameraX+W+TILE;x+=TILE){
  ctx.fillStyle=(x/TILE)%2?"#465057":"#3b454c";ctx.fillRect(x,FLOOR_Y,TILE,TILE);
  ctx.strokeStyle="#65707855";ctx.strokeRect(x+.5,FLOOR_Y+.5,TILE-1,TILE-1);
  ctx.fillStyle="#9ca6a522";ctx.fillRect(x+3,FLOOR_Y+4,10,2);
 }
 for(const [key,b] of blocks){const [gx,gy]=key.split(",").map(Number);drawBlock(gx*TILE,gy*TILE,b.material||"stone");}
 for(const c of crystals.values())drawCrystal(c.x,c.y);
 ctx.restore();
}
function drawBlock(x,y,type){
 const metal=type==="metal";ctx.fillStyle=metal?"#66757c":"#555e63";ctx.fillRect(x,y,TILE,TILE);
 ctx.fillStyle=metal?"#91a0a4":"#788287";ctx.fillRect(x+1,y+1,TILE-2,5);
 ctx.fillStyle="#1c252b55";ctx.fillRect(x+2,y+TILE-6,TILE-4,5);
 ctx.strokeStyle="#151d22";ctx.lineWidth=1;ctx.strokeRect(x+.5,y+.5,TILE-1,TILE-1);
 ctx.strokeStyle="#d4dce022";ctx.beginPath();ctx.moveTo(x+7,y+9);ctx.lineTo(x+25,y+9);ctx.stroke();
}
function drawCrystal(x,y){
 const bob=Math.sin(animTime*3+x*.02)*4;ctx.save();ctx.translate(x-cameraX,y-cameraY+bob);ctx.shadowColor="#69d7df";ctx.shadowBlur=17;ctx.fillStyle="#6ed4d9";ctx.beginPath();ctx.moveTo(0,-12);ctx.lineTo(9,-2);ctx.lineTo(5,11);ctx.lineTo(-6,8);ctx.lineTo(-10,-3);ctx.closePath();ctx.fill();ctx.shadowBlur=0;ctx.fillStyle="#e2ffff99";ctx.beginPath();ctx.moveTo(0,-9);ctx.lineTo(3,0);ctx.lineTo(-4,5);ctx.closePath();ctx.fill();ctx.restore();
}
function drawCharacter(p,isMe=false){
 const x=(isMe?me.x:p.renderX??p.x)-cameraX,y=(isMe?me.y:p.renderY??p.y)-cameraY;
 const moving=Math.abs(isMe?me.vx:(p.vx||0))>10,phase=animTime*13+(isMe?0:(p.x||0)*.01),leg=moving?Math.sin(phase)*4:0;
 ctx.save();ctx.translate(x,y);
 // Ground shadow
 ctx.fillStyle="#0007";ctx.beginPath();ctx.ellipse(12,45,16,4,0,0,Math.PI*2);ctx.fill();
 // Boots and legs
 ctx.fillStyle="#1b252c";ctx.fillRect(3,32,8,10+leg);ctx.fillRect(14,32,8,10-leg);
 ctx.fillStyle="#9a7953";ctx.fillRect(1,39+leg,11,5);ctx.fillRect(13,39-leg,11,5);
 // torso / jacket
 ctx.fillStyle=isMe?"#9a7044":"#537d7c";ctx.fillRect(2,17,21,18);
 ctx.fillStyle="#c4a16b";ctx.fillRect(10,18,4,16);ctx.fillStyle="#303a40";ctx.fillRect(4,21,5,8);ctx.fillRect(17,21,4,8);
 // arms
 ctx.fillStyle="#b58d68";ctx.fillRect(0,19,4,14);ctx.fillRect(22,19,4,14);
 // neck and head
 ctx.fillStyle="#b98f6b";ctx.fillRect(8,12,9,7);ctx.fillStyle="#39434a";ctx.fillRect(5,2,16,13);
 ctx.fillStyle="#b98f6b";ctx.fillRect(7,4,13,10);
 ctx.fillStyle="#29343a";ctx.fillRect(7,3,13,3);ctx.fillRect(6,6,3,5);
 ctx.fillStyle="#e0e7e8";ctx.fillRect(p.facing===-1?8:16,8,2,2);
 // utility pack
 ctx.fillStyle="#6c5943";ctx.fillRect(-2,19,4,12);ctx.fillStyle="#d0a65f";ctx.fillRect(-1,22,2,4);
 ctx.fillStyle="#eef2f3";ctx.font="10px Inter";ctx.textAlign="center";ctx.fillText(isMe?"YOU":(p.name||"PLAYER"),12,-8);
 ctx.restore();
}
function draw(){
 drawTerrain();
 for(const p of players.values())drawCharacter(p,false);
 if(joined)drawCharacter(me,true);
 if(performance.now()<toastUntil){ctx.fillStyle="#0b121bdc";ctx.fillRect(W/2-130,90,260,34);ctx.fillStyle="#e8c17c";ctx.font="bold 11px Inter";ctx.textAlign="center";ctx.fillText(toastText,W/2,112);}
 $("players").textContent=String(players.size+(joined?1:0));
}
function frame(t){const dt=Math.min(.033,(t-(lastTime||t))/1000);lastTime=t;update(dt,t);draw();requestAnimationFrame(frame);}
updateInventory();requestAnimationFrame(frame);
})();