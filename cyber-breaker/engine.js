(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.CyberLevels = api.Levels; root.CyberEngine = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const C = Object.freeze({ W:800, H:600, BRICK_W:56, BRICK_H:22, GAP:4,
    COLS:12, GRID_X:42, GRID_Y:60, PADDLE_Y:560, PADDLE_H:14,
    PADDLE_W:100, PADDLE_W_WIDE:160, PADDLE_KEY_SPEED:640, BALL_R:7,
    MAX_SPEED:1200, SLOW_FACTOR:0.6, DROP_SPEED:150, DROP_W:28, DROP_H:16,
    MAX_BALLS:6, MULT_MAX:10, START_LIVES:3, STEP:1/120,
    DURATION:Object.freeze({multi:15,pierce:8,wide:12,slow:10}), DROP_CHANCE:0.18 });
  const kinds = Object.keys(C.DURATION), clamp = (x,a,b) => Math.max(a,Math.min(b,x));
  const finite = x => typeof x === 'number' && Number.isFinite(x);
  const LEVELS = [
    {name:'First Light',speed:380,rows:['NNNNNNNNNNNN','NNNNNNNNNNNN','NNNNNNNNNNNN']},
    {name:'Chrome District',speed:410,rows:['NRNNRNNRNNRN','NNNNNNNNNNNN','RNNRNNRNNRNN','NNNNNNNNNNNN']},
    {name:'Reactor',speed:440,rows:['NNXNNXXNNXNN','NRNRNRNRNRNR','NNNNXXNNNNNN','RNNRNNRNNRNN','NNNNNNNNNNNN']},
    {name:'Firewall',speed:470,rows:['NNRNNXXNNRNN','NINNNNNNNNIN','NINRNNNNRNIN','NNNXNNNNXNNN','NINNNRRNNNIN','NNNNNNNNNNNN']},
    {name:'Neon Core',speed:500,rows:['RNRNXRRXNRNR','NNINNNNNNINN','XNRNRXXRNRNX','NNINNNNNNINN','RNRNXRRXNRNR','NNNNNNNNNNNN','XNRNRXXRNRNX','NNNNNNNNNNNN']}
  ];
  function validate(level) {
    const errors=[];
    if (!level || !Array.isArray(level.rows) || level.rows.length<1 || level.rows.length>12)
      return {ok:false,errors:['rows must contain 1..12 strings']};
    if (!finite(level.speed) || level.speed<300 || level.speed>700) errors.push('speed must be 300..700');
    if (level.rows.some(r=>typeof r!=='string' || r.length!==12 || /[^.NRXI]/.test(r)))
      return {ok:false,errors:errors.concat('invalid row length or character')};
    const rows=level.rows, h=rows.length, reached=new Set(), queue=[];
    let destructible=0;
    rows.forEach((row,y)=>Array.from(row).forEach((ch,x)=>{
      if ('NRX'.includes(ch)) destructible++;
      if ((x===0 || x===11 || y===0 || y===h-1) && ch!=='I') { reached.add(y*12+x); queue.push([x,y]); }
    }));
    for(let i=0;i<queue.length;i++) {
      const [x,y]=queue[i];
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const nx=x+dx,ny=y+dy,id=ny*12+nx;
        if(nx>=0 && nx<12 && ny>=0 && ny<h && rows[ny][nx]!=='I' && !reached.has(id)) {
          reached.add(id); queue.push([nx,ny]);
        }
      }
    }
    if (!destructible) errors.push('level needs a destructible brick');
    rows.forEach((row,y)=>Array.from(row).forEach((ch,x)=>{
      if ('NRX'.includes(ch) && !reached.has(y*12+x)) errors.push('sealed brick at '+x+','+y);
    }));
    return {ok:errors.length===0,errors};
  }
  const Levels={COLS:12,LEVELS,validate,parse(level) {
    if(!validate(level).ok) throw new RangeError('Invalid level');
    return {cols:12,rows:level.rows.length,cells:level.rows.map(row=>Array.from(row,ch=>ch==='.'?null:ch))};
  }};
  function rngFor(seed) {
    return function () { seed|=0; seed=seed+0x6D2B79F5|0; let t=Math.imul(seed^seed>>>15,1|seed);
      t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };
  }
  // Slab intersection with an expanded rectangle; entry normals point outwards.
  function sweep(ball,dx,dy,rect) {
    const lo=[rect.x-ball.r,rect.y-ball.r], hi=[rect.x+rect.w+ball.r,rect.y+rect.h+ball.r];
    const p=[ball.x,ball.y], d=[dx,dy]; let enter=-Infinity, exit=Infinity,nx=0,ny=0;
    for(let a=0;a<2;a++) {
      if(Math.abs(d[a])<1e-12) { if(p[a]<lo[a] || p[a]>hi[a]) return null; continue; }
      let near=(lo[a]-p[a])/d[a],far=(hi[a]-p[a])/d[a],normal=-1;
      if(near>far) { [near,far]=[far,near];normal=1; }
      if(near>enter+1e-10) {enter=near;nx=a===0?normal:0;ny=a===1?normal:0;}
      else if(Math.abs(near-enter)<1e-10) {if(a===0)nx=normal;else ny=normal;}
      exit=Math.min(exit,far);
      if(enter>exit) return null;
    }
    if(enter < -1e-9 || enter>1 || exit<0) return null;
    return {t:Math.max(0,enter),nx,ny};
  }
  function createGame(options) {
    options=options || {};
    const levels=options.levels===undefined?LEVELS:options.levels;
    const initialLives=options.lives===undefined?3:options.lives;
    const initialLevel=options.level===undefined?1:options.level;
    if(!Array.isArray(levels) || !levels.length || levels.some(l=>!validate(l).ok) ||
       !Number.isInteger(initialLives) || initialLives<1 || !Number.isInteger(initialLevel) ||
       initialLevel<1 || initialLevel>levels.length || (options.seed!==undefined && !Number.isInteger(options.seed)))
      throw new RangeError('Invalid game options');
    let random=rngFor(options.seed===undefined?1:options.seed), nextId=1, pending=[], sink=pending;
    let keys={left:false,right:false}, mouse=true;
    const state={phase:'ready',resumePhase:null,level:initialLevel,levelCount:levels.length,lives:initialLives,
      score:0,best:0,multiplier:1,time:0,field:{w:C.W,h:C.H},paddle:{x:400,y:560,w:100,h:14,target:400},
      balls:[],bricks:[],drops:[],bonuses:{multi:0,pierce:0,wide:0,slow:0},remaining:0};
    const emit=(type,fields)=>sink.push(Object.assign({type},fields));
    const addScore=n=>{state.score+=n;state.best=Math.max(state.best,state.score);};
    function multiplier(value) { if(state.multiplier!==value) {state.multiplier=value;emit('multiplierChange',{value});} }
    function newBall(stuck=true) {return {id:nextId++,x:state.paddle.x,y:C.PADDLE_Y-C.BALL_R,
      vx:0,vy:-levels[state.level-1].speed,r:C.BALL_R,stuck,pierced:[]};}
    function clearBonuses() { for(const k of kinds) state.bonuses[k]=0;state.paddle.w=C.PADDLE_W;state.drops=[]; }
    function load(level) {
      state.level=level;state.phase='ready';state.resumePhase=null;clearBonuses();multiplier(1);
      state.paddle.x=400;state.paddle.target=400;keys={left:false,right:false};mouse=true;
      state.bricks=[];state.remaining=0;
      Levels.parse(levels[level-1]).cells.forEach((row,r)=>row.forEach((kind,c)=>{
        if(!kind)return; const hp=kind==='R'?3:kind==='I'?0:1;
        state.bricks.push({id:nextId++,col:c,row:r,x:C.GRID_X+c*60,y:C.GRID_Y+r*26,w:56,h:22,kind,hp,maxHp:hp,alive:true});
        if(kind!=='I')state.remaining++;
      }));
      state.balls=[newBall()];emit('levelStart',{level});
    }
    function destroy(brick,explosions) {
      brick.hp=0;brick.alive=false;state.remaining--;
      const points=({N:10,R:30,X:20})[brick.kind]*state.multiplier;
      addScore(points);emit('brickDestroyed',{brickId:brick.id,x:brick.x+28,y:brick.y+11,kind:brick.kind,points,multiplier:state.multiplier});
      multiplier(Math.min(C.MULT_MAX,state.multiplier+1));
      if(random()<C.DROP_CHANCE) {
        const drop={id:nextId++,kind:kinds[Math.floor(random()*4)],x:brick.x+28,y:brick.y+11,w:28,h:16};
        state.drops.push(drop);emit('dropSpawn',{dropId:drop.id,kind:drop.kind,x:drop.x,y:drop.y});
      }
      if(brick.kind==='X')explosions.push(brick);
    }
    function damage(brick,pierce) {
      const explosions=[];
      function hit(b,kill) {
        if(!b.alive)return;
        if(b.kind==='I') {emit('brickHit',{brickId:b.id,x:b.x+28,y:b.y+11,hp:b.hp});return;}
        b.hp=kill?0:b.hp-1;
        if(b.hp<=0)destroy(b,explosions);
        else {addScore(2);emit('brickHit',{brickId:b.id,x:b.x+28,y:b.y+11,hp:b.hp});}
      }
      hit(brick,pierce);
      for(let i=0;i<explosions.length;i++) {
        const source=explosions[i], neighbours=state.bricks.filter(b=>b.alive && b.kind!=='I' &&
          Math.abs(b.col-source.col)<=1 && Math.abs(b.row-source.row)<=1);
        emit('explosion',{x:source.x+28,y:source.y+11,brickIds:neighbours.map(b=>b.id)});
        neighbours.forEach(b=>hit(b,false));
      }
    }
    function levelEnd() {
      if(state.remaining===0 && state.phase==='playing') {
        state.phase='levelComplete';clearBonuses();state.balls=[];emit('levelComplete',{level:state.level,score:state.score});
      }
    }
    function normalize(ball) {
      let speed=Math.hypot(ball.vx,ball.vy);
      if(speed>C.MAX_SPEED) {ball.vx*=C.MAX_SPEED/speed;ball.vy*=C.MAX_SPEED/speed;speed=C.MAX_SPEED;}
      if(Math.abs(ball.vy)<speed*0.2) {ball.vy=(ball.vy>0?1:-1)*speed*0.2;ball.vx=(ball.vx<0?-1:1)*Math.sqrt(speed*speed-ball.vy*ball.vy);}
    }
    function moveBall(ball,dt) {
      let remaining=dt;
      for(let iteration=0;iteration<16 && remaining>1e-10 && state.phase==='playing';iteration++) {
        const factor=state.bonuses.slow>0?C.SLOW_FACTOR:1;
        const dx=ball.vx*factor*remaining,dy=ball.vy*factor*remaining;
        const hits=[];const add=(hit,type,object)=>{if(hit && hit.t>=0 && hit.t<=1)hits.push(Object.assign(hit,{type,object}));};
        if(dx<0)add({t:(ball.r-ball.x)/dx,nx:1,ny:0},'wall','left');
        if(dx>0)add({t:(C.W-ball.r-ball.x)/dx,nx:-1,ny:0},'wall','right');
        if(dy<0)add({t:(ball.r-ball.y)/dy,nx:0,ny:1},'wall','top');
        const paddle=state.paddle;
        if(dy>0 && ball.y+ball.r<=paddle.y+1e-7)
          add(sweep(ball,dx,dy,{x:paddle.x-paddle.w/2,y:paddle.y,w:paddle.w,h:paddle.h}),'paddle',paddle);
        for(const brick of state.bricks) {
          if(!brick.alive || (state.bonuses.pierce>0 && brick.kind!=='I'))continue;
          // Resolve accidental penetration before sweeping; a safe outward push causes no damage.
          if(ball.x>brick.x-ball.r+1e-8 && ball.x<brick.x+brick.w+ball.r-1e-8 &&
             ball.y>brick.y-ball.r+1e-8 && ball.y<brick.y+brick.h+ball.r-1e-8) {
            const edges=[{d:ball.x-brick.x+ball.r,x:brick.x-ball.r-1e-4},
              {d:brick.x+brick.w+ball.r-ball.x,x:brick.x+brick.w+ball.r+1e-4},
              {d:ball.y-brick.y+ball.r,y:brick.y-ball.r-1e-4},
              {d:brick.y+brick.h+ball.r-ball.y,y:brick.y+brick.h+ball.r+1e-4}];
            edges.sort((a,b)=>a.d-b.d);if(edges[0].x!==undefined)ball.x=edges[0].x;else ball.y=edges[0].y;
          }
          add(sweep(ball,dx,dy,brick),'brick',brick);
        }
        const rank={paddle:0,brick:1,wall:2};
        hits.sort((a,b)=>a.t-b.t || rank[a.type]-rank[b.type] || ((a.object.id||0)-(b.object.id||0)));
        const hit=hits[0],travel=hit?hit.t:1;
        if(state.bonuses.pierce>0) {
          const crossed=state.bricks.filter(b=>b.alive && b.kind!=='I').map(b=>({b,h:
            ball.x>=b.x-ball.r && ball.x<=b.x+b.w+ball.r && ball.y>=b.y-ball.r && ball.y<=b.y+b.h+ball.r
              ? {t:0} : sweep(ball,dx,dy,b)}))
            .filter(v=>v.h && v.h.t<=travel+1e-9).sort((a,b)=>a.h.t-b.h.t || a.b.id-b.b.id);
          for(const entry of crossed) if(entry.b.alive) damage(entry.b,true);
        }
        ball.x+=dx*travel;ball.y+=dy*travel;
        levelEnd();if(state.phase!=='playing')return;
        if(!hit)break;
        remaining*=1-travel;
        ball.x+=hit.nx*1e-4;ball.y+=hit.ny*1e-4;
        if(hit.type==='paddle') {
          const offset=clamp((ball.x-paddle.x)/(paddle.w/2),-1,1);
          const speed=Math.min(Math.hypot(ball.vx,ball.vy)*1.015,levels[state.level-1].speed+160,C.MAX_SPEED);
          ball.vx=Math.sin(offset*Math.PI/3)*speed;ball.vy=-Math.cos(offset*Math.PI/3)*speed;
          multiplier(1);emit('paddleHit',{ballId:ball.id,x:ball.x,y:ball.y,offset});
        } else {
          let nx=hit.nx,ny=hit.ny;
          if(hit.type==='brick') {
            for(const other of hits) if(other.type==='brick' && Math.abs(other.t-hit.t)<1e-9) {
              nx=nx||other.nx;ny=ny||other.ny;
              if(other.object.alive)damage(other.object,false);
            }
          } else emit('wallHit',{ballId:ball.id,x:ball.x,y:ball.y,side:hit.object});
          if(nx)ball.vx=-ball.vx;if(ny)ball.vy=-ball.vy;normalize(ball);
        }
        levelEnd();
      }
      ball.x=clamp(ball.x,ball.r,C.W-ball.r);ball.y=Math.max(ball.r,ball.y);
    }
    function pickup(kind) {
      const refreshed=state.bonuses[kind]>0;state.bonuses[kind]=C.DURATION[kind];
      emit('bonusPickup',{kind,duration:C.DURATION[kind],refreshed});
      if(kind==='wide') {
        state.paddle.w=C.PADDLE_W_WIDE;state.paddle.x=clamp(state.paddle.x,80,720);state.paddle.target=clamp(state.paddle.target,80,720);
      }
      if(kind==='multi' && state.balls.length<3) {
        const source=state.balls.find(b=>!b.stuck);if(!source)return;
        const angle=Math.atan2(source.vy,source.vx),speed=Math.hypot(source.vx,source.vy);
        let n=0;while(state.balls.length<3 && state.balls.length<C.MAX_BALLS) {
          const a=angle+(n++===0?-25:25)*Math.PI/180;
          state.balls.push({id:nextId++,x:source.x,y:source.y,vx:Math.cos(a)*speed,vy:Math.sin(a)*speed,r:7,stuck:false,pierced:[]});
        }
      }
    }
    function step(dt) {
      state.time+=dt;const p=state.paddle;
      if(keys.left!==keys.right) {p.x+= (keys.left?-1:1)*C.PADDLE_KEY_SPEED*dt;p.target=p.x;}
      else if(mouse)p.x=p.target;
      p.x=clamp(p.x,p.w/2,C.W-p.w/2);p.target=clamp(p.target,p.w/2,C.W-p.w/2);
      for(const b of state.balls) if(b.stuck){b.x=p.x;b.y=p.y-b.r;}
      if(state.phase!=='playing')return;
      for(const k of kinds) if(state.bonuses[k]>0) {
        state.bonuses[k]=Math.max(0,state.bonuses[k]-dt);
        if(state.bonuses[k]===0) {
          emit('bonusExpire',{kind:k});
          if(k==='wide')p.w=C.PADDLE_W;
          if(k==='multi' && state.balls.length>1)state.balls=[state.balls.slice().sort((a,b)=>b.y-a.y||a.id-b.id)[0]];
        }
      }
      for(const ball of state.balls.slice()) {
        if(![ball.x,ball.y,ball.vx,ball.vy].every(finite) || Math.hypot(ball.vx,ball.vy)===0) {
          Object.assign(ball,newBall());continue;
        }
        if(!ball.stuck) {normalize(ball);moveBall(ball,dt);}
        if(state.phase!=='playing')return;
      }
      state.balls=state.balls.filter(ball=>{if(ball.y-ball.r>C.H){emit('ballLost',{ballId:ball.id});return false;}return true;});
      if(!state.balls.length) {
        state.lives--;emit('lifeLost',{lives:state.lives});clearBonuses();multiplier(1);
        if(state.lives>0){state.phase='ready';state.balls=[newBall()];}
        else {state.phase='gameOver';emit('gameOver',{score:state.score});}
        return;
      }
      state.drops=state.drops.filter(drop=>{
        drop.y+=C.DROP_SPEED*dt;
        if(Math.abs(drop.x-p.x)<(drop.w+p.w)/2 && drop.y+drop.h/2>=p.y && drop.y-drop.h/2<=p.y+p.h) {
          pickup(drop.kind);return false;
        }
        return drop.y-drop.h/2<=C.H;
      });
    }
    function pause() {
      if(state.phase!=='ready' && state.phase!=='playing')return false;
      state.resumePhase=state.phase;state.phase='paused';emit('pause');return true;
    }
    function resume() {
      if(state.phase!=='paused')return false;
      state.phase=state.resumePhase;state.resumePhase=null;emit('resume');return true;
    }
    const game={state,
      update(dt) {
        if(!finite(dt) || dt<=0 || !['ready','playing'].includes(state.phase))return [];
        const events=[];sink=events;
        try {dt=Math.min(dt,0.05);const count=Math.ceil(dt/C.STEP);
          for(let i=0;i<count && ['ready','playing'].includes(state.phase);i++)step(dt/count);
        } finally {sink=pending;}
        return events;
      },
      drainEvents(){const events=pending;pending=[];sink=pending;return events;},
      setPaddleTarget(x){if(!finite(x))return;state.paddle.target=clamp(x,state.paddle.w/2,C.W-state.paddle.w/2);mouse=true;keys={left:false,right:false};},
      setKeys(value){if(!value || typeof value!=='object')return;keys={left:value.left===true,right:value.right===true};mouse=false;},
      launch(){if(state.phase!=='ready')return false;
        const ball=state.balls[0],a=(-90+(random()*40-20))*Math.PI/180,speed=levels[state.level-1].speed;
        ball.stuck=false;ball.vx=Math.cos(a)*speed;ball.vy=Math.sin(a)*speed;state.phase='playing';emit('launch',{ballId:ball.id});return true;},
      pause,resume,togglePause(){return state.phase==='paused'?resume():pause();},
      nextLevel(){if(state.phase!=='levelComplete')return false;
        if(state.level===levels.length){state.phase='victory';emit('victory',{score:state.score});}else load(state.level+1);return true;},
      restart(level=1){if(!Number.isInteger(level)||level<1||level>levels.length)return;
        pending=[];sink=pending;random=rngFor(options.seed===undefined?1:options.seed);nextId=1;
        state.score=0;state.lives=initialLives;state.time=0;load(level);}
    };
    load(initialLevel);return game;
  }
  return {CONST:C,Levels,createGame};
});
