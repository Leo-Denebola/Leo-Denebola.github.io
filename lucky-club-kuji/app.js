"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const GRADES = ["A", "B", "C", "D", "E", "F"];
  const STORAGE = "lucky-club-kuji-v1:" + location.pathname.replace(/index\.html$/, "").replace(/\/$/, "");
  const MAX_TICKETS = 120;
  const MAX_PHOTO_SIZE = 1_000_000;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const stamp = (id) => String(id).padStart(3, "0");
  const el = (tag, cls, value) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value !== undefined) node.textContent = value;
    return node;
  };

  // 사진에는 일반적인 이미지 경로만 허용하고 HTML 삽입은 하지 않는다.
  function imagePath(value) {
    if (typeof value !== "string" || value.length > MAX_PHOTO_SIZE) return "";
    const s = value.trim();
    if (!s) return "";
    if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s)) return s;
    try {
      const url = new URL(s, location.href);
      if (url.protocol === "https:" || url.protocol === "http:" || (url.protocol === "file:" && !/^[a-z]+:/i.test(s))) return s;
    } catch {}
    return "";
  }

  function normalizeConfig(config) {
    if (!config || typeof config.title !== "string" || !config.title.trim() || config.title.length > 48 ||
        !Array.isArray(config.prizes) || config.prizes.length !== GRADES.length) throw new Error("행사 설정을 확인해 주세요.");
    const prizes = GRADES.map((grade, i) => {
      const p = config.prizes[i];
      if (!p || p.grade !== grade || typeof p.name !== "string" || !p.name.trim() ||
          p.name.length > 60 || !Number.isInteger(p.count) || p.count < 0 || p.count > MAX_TICKETS) {
        throw new Error(grade + "상 상품명과 수량을 확인해 주세요.");
      }
      return { grade, name:p.name.trim(), count:p.count, image:imagePath(p.image) };
    });
    const total = prizes.reduce((n,p) => n+p.count,0);
    if (total < 1 || total > MAX_TICKETS) throw new Error("티켓 총수는 1~120장이어야 해요.");
    return { title:config.title.trim(), prizes };
  }

  // Fisher–Yates 셔플. 티켓 위치를 최초에 배정하고 등급별 수량을 정확히 보존한다.
  function unbiasedInt(maxExclusive) {
    const range = 4294967296;
    const bound = range - range % maxExclusive;
    const buffer = new Uint32Array(1);
    do { crypto.getRandomValues(buffer); } while (buffer[0] >= bound);
    return buffer[0] % maxExclusive;
  }
  function newBoard(config, sound = false) {
    const clean = normalizeConfig(config);
    const pool = clean.prizes.flatMap(p => Array(p.count).fill(p.grade));
    for (let i=pool.length-1;i>0;i--) {
      const j = unbiasedInt(i+1);
      [pool[i],pool[j]] = [pool[j],pool[i]];
    }
    return { version:1, boardId: Array.from(crypto.getRandomValues(new Uint32Array(4)), x=>x.toString(16)).join("-"),
      config:clean, sound:Boolean(sound), tickets:pool.map((grade,i)=>({id:i+1,grade,openedAt:null,order:null})) };
  }

  function decodeState(raw) {
    const s = JSON.parse(raw);
    if (!s || s.version !== 1 || typeof s.boardId !== "string" || !Array.isArray(s.tickets)) throw new Error("bad state");
    const config = normalizeConfig(s.config);
    const total = config.prizes.reduce((n,p)=>n+p.count,0);
    if (total !== s.tickets.length) throw new Error("bad count");
    const orders = new Set();
    const counts = Object.fromEntries(GRADES.map(g=>[g,0]));
    s.tickets.forEach((t,i)=>{
      if (!t || t.id !== i+1 || !GRADES.includes(t.grade)) throw new Error("bad ticket");
      counts[t.grade]++;
      const open = t.openedAt !== null;
      if (open) {
        if (!Number.isFinite(t.openedAt) || t.openedAt<=0 || !Number.isInteger(t.order) || t.order<1 || t.order>total || orders.has(t.order)) throw new Error("bad order");
        orders.add(t.order);
      } else if (t.order !== null) throw new Error("bad closed ticket");
    });
    if (config.prizes.some(p=>p.count !== counts[p.grade]) || [...orders].some(x=>x>orders.size)) throw new Error("bad distribution");
    return { ...s, config, sound:Boolean(s.sound) };
  }

  const fallback = {title:"우리들의 럭키 드로우", prizes:GRADES.map((grade,i)=>({
    grade,name:["스페셜 선물","럭키 선물","미니 굿즈","간식 세트","달콤한 간식","참가 선물"][i],
    count:[1,2,5,10,12,18][i],image:""}))};
  let defaults, state, storageOK = true, initialNotice = "";
  try { defaults = normalizeConfig(window.KUJI_DEFAULTS || fallback); }
  catch { defaults = normalizeConfig(fallback); initialNotice = "config.js의 설정이 올바르지 않아 기본 구성으로 시작했어요."; }

  function notice(message) {
    $("notice").textContent = message;
    $("notice").hidden = !message;
  }
  function persist(next) {
    try {
      localStorage.setItem(STORAGE, JSON.stringify(next));
      storageOK = true;
      return true;
    } catch {
      storageOK = false;
      notice("브라우저 저장 공간을 사용할 수 없어요. 새로고침하면 추첨 내역이 사라질 수 있어요.");
      return false;
    }
  }
  try {
    const raw = localStorage.getItem(STORAGE);
    state = raw ? decodeState(raw) : newBoard(defaults);
  } catch {
    state = newBoard(defaults);
    initialNotice = "저장된 데이터를 불러올 수 없어 새 추첨판을 만들었어요.";
  }
  persist(state);
  if (initialNotice && storageOK) notice(initialNotice);

  function getPrize(grade) { return state.config.prizes.find(p=>p.grade===grade); }
  function history() { return state.tickets.filter(t=>t.openedAt!==null).sort((a,b)=>b.order-a.order); }
  function remainingCounts() {
    const counts = Object.fromEntries(GRADES.map(g=>[g,0]));
    state.tickets.forEach(t=>{if(t.openedAt===null) counts[t.grade]++;});
    return counts;
  }
  function drawImage(container, src, fallbackText, alt, label) {
    container.replaceChildren();
    if (src) {
      const img = el("img"); img.alt = alt; img.src = src;
      if (label) container.classList.add("with-photo");
      img.addEventListener("error",()=>{
        container.classList.remove("with-photo"); container.replaceChildren(el("span","",fallbackText));
      },{once:true});
      container.append(img);
      if (label) container.append(el("span","",fallbackText));
    } else {
      container.classList.remove("with-photo");
      container.append(el("span","",fallbackText));
    }
  }
  function renderSound() {
    $("soundBtn").setAttribute("aria-pressed", String(state.sound));
    $("soundIcon").textContent = state.sound ? "♫" : "♪";
    $("soundText").textContent = state.sound ? "소리 켬" : "소리 끔";
  }
  function ticketNode(t) {
    const isOpen = t.openedAt !== null;
    const btn = el("button", "ticket" + (isOpen ? " is-opened rank-"+t.grade : ""));
    btn.type = "button"; btn.disabled = isOpen;
    btn.dataset.ticketId = String(t.id);
    btn.setAttribute("aria-label", stamp(t.id)+"번 티켓"+(isOpen?", "+t.grade+"상 개봉 완료":", 선택하여 개봉"));
    const main=el("span","ticket-main");
    main.append(el("span","ticket-no","NO."+stamp(t.id)));
    if (isOpen) {
      const grade=el("span","ticket-grade",t.grade); grade.append(el("small","","상"));
      main.append(grade,el("span","ticket-word","OPENED"));
    } else {
      main.append(el("span","ticket-symbol","✳"),el("span","ticket-word","LUCKY"));
      const stub=el("span","ticket-stub"); stub.append(el("span","","TEAR")); btn.append(main,stub);
      btn.addEventListener("click",()=>openTicket(t.id));
      return btn;
    }
    btn.append(main);
    return btn;
  }

  const displayTime = (n) => new Intl.DateTimeFormat("ko-KR",{hour:"2-digit",minute:"2-digit",second:"2-digit"}).format(new Date(n));
  function historyNode(t, full) {
    const row=el("div","history-item rank-"+t.grade);
    const desc=el("div","history-desc");
    desc.append(el("strong","",getPrize(t.grade).name),el("small","","#"+stamp(t.id)+" · "+displayTime(t.openedAt)));
    row.append(el("div","history-badge",t.grade),desc);
    if (full) row.append(el("span","history-seq",t.order+"번째"));
    return row;
  }
  function renderHistory() {
    const records=history();
    $("historySummary").textContent="개봉한 티켓 "+records.length+"장 / 전체 "+state.tickets.length+"장";
    $("historyList").replaceChildren(...(records.length?records.map(t=>historyNode(t,true)):[el("p","recent-empty","아직 추첨 기록이 없어요.")]));
    $("downloadHistory").disabled=!records.length;
  }
  function render() {
    const records=history();
    const remaining=state.tickets.length-records.length;
    $("eventTitle").textContent=state.config.title;
    document.title=state.config.title+" | Lucky Club";
    $("eventStatus").textContent=remaining ? "추첨 진행 중" : "추첨 종료";
    $("remainingBig").textContent=remaining;
    $("totalBig").textContent=state.tickets.length;
    $("openedCount").textContent=records.length;
    $("progressFill").style.width=(remaining/state.tickets.length*100)+"%";
    $("prizeCount").textContent=remaining+"개";
    $("boardSubtitle").textContent=remaining?"티켓을 한 장 선택해 주세요.":"모든 티켓의 개봉이 완료됐어요!";
    $("ticketGrid").replaceChildren(...state.tickets.map(ticketNode));
    const counts=remainingCounts();
    $("prizeList").replaceChildren(...state.config.prizes.filter(p=>p.count>0).map(p=>{
      const row=el("div","prize-row rank-"+p.grade+(counts[p.grade]===0?" sold":""));
      const pic=el("div","prize-badge"); drawImage(pic,p.image,p.grade,p.name,true);
      const meta=el("div","prize-meta"); meta.append(el("strong","",p.name),el("small","",p.grade+"상"));
      const qty=el("div","prize-qty",counts[p.grade]); qty.append(el("span",""," / "+p.count));
      row.append(pic,meta,qty); return row;
    }));
    $("recentList").replaceChildren(...(records.length?records.slice(0,3).map(t=>historyNode(t,false)):[el("p","recent-empty","첫 번째 행운을 열어 봐!")]));
    renderSound();
    if ($("historyDialog").open) renderHistory();
  }

  // 음향은 외부 음원을 사용하지 않고 Web Audio에서 짧은 효과음을 직접 생성한다.
  let ctx;
  function unlockAudio() {
    if (!state.sound) return;
    try {
      ctx ||= new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state==="suspended") ctx.resume().catch(()=>{});
    } catch {}
  }
  function chime(grade) {
    if (!state.sound || !ctx || ctx.state!=="running") return;
    const notes=grade==="A"?[523.25,659.25,783.99,1046.5]:grade==="B"?[523.25,698.46,880]:[659.25,783.99];
    notes.forEach((freq,i)=>{
      const o=ctx.createOscillator(), g=ctx.createGain(), t=ctx.currentTime+i*.095;
      o.type="sine"; o.frequency.value=freq; g.gain.setValueAtTime(0,t);
      g.gain.linearRampToValueAtTime(.08,t+.02); g.gain.exponentialRampToValueAtTime(.001,t+.25);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t+.27);
    });
  }
  $("soundBtn").addEventListener("click",()=>{
    state.sound=!state.sound;
    persist(state); renderSound();
    unlockAudio();
    if(state.sound) chime("F");
  });

  let draw=null, drag=null, revealTimer=null, particleTimer=null;
  const drawDialog=$("drawDialog"), bigTicket=$("bigTicket");
  function setProgress(value) {
    if (!draw) return;
    draw.progress=Math.max(0,Math.min(1,value));
    bigTicket.style.setProperty("--open",(draw.progress*100)+"%");
    $("tearMeter").style.width=(draw.progress*100)+"%";
  }
  function clearDrawTimers() {
    clearTimeout(revealTimer); clearTimeout(particleTimer);
    revealTimer=particleTimer=null;
    $("particles").replaceChildren();
  }
  function openTicket(id) {
    if (draw || drawDialog.open || !$("ticketGrid").querySelector('[data-ticket-id="'+id+'"]:not(:disabled)')) return;
    const t=state.tickets[id-1];
    if (!t || t.openedAt!==null) return;
    unlockAudio(); clearDrawTimers();
    draw={id,boardId:state.boardId,progress:0,committed:false,finished:false,showResult:false};
    drag=null;
    $("drawNumber").textContent="TICKET "+stamp(id);
    $("coverSerial").textContent="TICKET "+stamp(id);
    $("drawHeading").textContent="티켓을 개봉해 봐!";
    $("drawInstruction").textContent="왼쪽의 손잡이를 오른쪽 끝까지 밀어 주세요.";
    $("insideGrade").textContent="?";
    $("insideWord").textContent="행운을 확인해 봐";
    $("ticketInside").className="ticket-inside";
    $("drawStage").classList.remove("finished");
    bigTicket.classList.remove("revealed","finishing","entering");
    $("resultDetail").hidden=true;
    $("drawClose").setAttribute("aria-label","닫기");
    $("drawAction").textContent="버튼으로 개봉하기";
    $("drawAction").disabled=false;
    $("tearHandle").disabled=false;
    setProgress(0);
    drawDialog.showModal();
    void bigTicket.offsetWidth;
    bigTicket.classList.add("entering");
    $("tearHandle").focus({preventScroll:true});
  }
  // 첫 실제 개봉 동작에서 당첨을 기록한다. 결과가 노출된 뒤 취소하거나 새로고침해도 재추첨되지 않는다.
  function commitDraw() {
    if (!draw) return false;
    if (draw.committed) return true;
    if (storageOK) {
      try {
        const raw=localStorage.getItem(STORAGE);
        if (raw) {
          const latest=decodeState(raw);
          if (latest.boardId!==draw.boardId || latest.tickets[draw.id-1]?.openedAt!==null) {
            state=latest; closeDraw(); render(); notice("다른 탭에서 추첨 상태가 변경됐어요. 티켓을 다시 선택해 주세요."); return false;
          }
          state=latest;
        }
      } catch {}
    }
    const t=state.tickets[draw.id-1];
    if (!t || t.openedAt!==null || draw.boardId!==state.boardId) return false;
    t.openedAt=Date.now();
    t.order=state.tickets.filter(x=>x.openedAt!==null).length;
    draw.committed=true;
    draw.grade=t.grade;
    persist(state);
    const prize=getPrize(t.grade);
    $("insideGrade").textContent=t.grade;
    $("insideWord").textContent=prize.name;
    $("ticketInside").classList.add("rank-"+t.grade);
    $("drawClose").setAttribute("aria-label","개봉 완료 후 결과 확인");
    render();
    return true;
  }
  function confetti(grade) {
    if (reducedMotion) return;
    const count=grade==="A"?90:grade==="B"?50:grade==="C"?26:12;
    const colors=grade==="A"?["#ffcf62","#fff5b8","#e99751","#fff"]:
      grade==="B"?["#ffa78f","#fdd4c2","#f9c4dc","#fff"]:
      ["#bce5cc","#d3e7f6","#e7d8f6","#fff"];
    const layer=$("particles"); layer.replaceChildren();
    for(let i=0;i<count;i++){
      const p=el("i","particle"), a=Math.random()*Math.PI*2, radius=70+Math.random()*270;
      p.style.setProperty("--dx",Math.cos(a)*radius+"px");
      p.style.setProperty("--dy",Math.sin(a)*radius+"px");
      p.style.setProperty("--duration",(0.45+Math.random()*.9)+"s");
      p.style.setProperty("--rotate",(Math.random()*650-325)+"deg");
      p.style.setProperty("--size",(3+Math.random()*6)+"px");
      p.style.setProperty("--particle-color",colors[i%colors.length]);
      layer.append(p);
    }
    particleTimer=setTimeout(()=>layer.replaceChildren(),1500);
  }
  function showResult() {
    if(!draw || !draw.committed || draw.showResult) return;
    draw.showResult=true;
    const prize=getPrize(draw.grade);
    const result=$("resultDetail");
    result.className="result-detail rank-"+draw.grade;
    $("resultImage").className="result-image rank-"+draw.grade;
    drawImage($("resultImage"),prize.image,"🎁",prize.name,false);
    $("resultRank").textContent=draw.grade+"상 당첨!";
    $("resultName").textContent=prize.name;
    $("resultNote").textContent=draw.grade==="A"?"최고 등급에 당첨됐어!":"당첨을 축하해!";
    result.hidden=false;
    $("drawAction").disabled=false;
    $("drawAction").textContent="추첨판으로 돌아가기";
    $("drawClose").setAttribute("aria-label","추첨판으로 돌아가기");
    $("drawAction").focus({preventScroll:true});
    if (window.innerHeight < 600) $("drawAction").scrollIntoView({block:"nearest"});
  }
  function finishDraw() {
    if(!draw || draw.finished) return;
    if(!commitDraw()) return;
    draw.finished=true;
    drag=null;
    $("tearHandle").disabled=true;
    $("drawHeading").textContent="당첨 결과";
    $("drawInstruction").textContent="티켓의 등급을 확인해 봐!";
    $("drawAction").disabled=true;
    $("drawAction").textContent="당첨 결과 확인 중…";
    bigTicket.classList.add("finishing");
    setProgress(1);
    const finishVisual=()=>{
      if(!draw || !draw.finished) return;
      bigTicket.classList.add("revealed");
      $("drawStage").classList.add("finished");
      chime(draw.grade); confetti(draw.grade);
      revealTimer=setTimeout(showResult,reducedMotion?0:650);
    };
    revealTimer=setTimeout(finishVisual,reducedMotion?0:240);
  }
  function closeDraw() {
    if(!draw && !drawDialog.open) return;
    const id=draw?.id;
    clearDrawTimers(); drag=null; draw=null;
    if(drawDialog.open) drawDialog.close();
    const next=$("ticketGrid").querySelector('[data-ticket-id="'+id+'"]:not(:disabled)') ||
      $("ticketGrid").querySelector("button:not(:disabled)") || $("historyBtn");
    next.focus({preventScroll:true});
  }
  function attemptCloseDraw() {
    if (!draw) return;
    if(draw.committed && !draw.finished) finishDraw();
    else if(draw.finished && !draw.showResult) {
      clearTimeout(revealTimer); bigTicket.classList.add("revealed"); $("drawStage").classList.add("finished"); showResult();
    } else closeDraw();
  }
  $("drawClose").addEventListener("click",attemptCloseDraw);
  drawDialog.addEventListener("cancel",e=>{e.preventDefault(); attemptCloseDraw();});
  $("drawAction").addEventListener("click",()=>{
    unlockAudio();
    if(draw?.showResult) closeDraw(); else finishDraw();
  });
  $("tearHandle").addEventListener("click",e=>{
    // 키보드/보조 기술의 클릭은 즉시 열고, 포인터는 아래의 드래그 처리에 맡긴다.
    if(e.detail===0){unlockAudio(); finishDraw();}
  });
  bigTicket.addEventListener("pointerdown",e=>{
    if(!draw || draw.finished || e.button!==0 || drag) return;
    e.preventDefault(); unlockAudio();
    drag={id:e.pointerId,x:e.clientX,start:draw.progress,width:bigTicket.getBoundingClientRect().width};
    bigTicket.setPointerCapture(e.pointerId);
  });
  bigTicket.addEventListener("pointermove",e=>{
    if(!drag || drag.id!==e.pointerId || !draw || draw.finished) return;
    e.preventDefault();
    const progress=Math.max(draw.progress,drag.start+(e.clientX-drag.x)/Math.max(1,drag.width*.87));
    if(progress>.035 && !commitDraw()) return;
    setProgress(progress);
    if(progress>=.9) finishDraw();
  });
  function endDrag(e){
    if(drag?.id!==e.pointerId)return;
    if(bigTicket.hasPointerCapture(e.pointerId)) bigTicket.releasePointerCapture(e.pointerId);
    drag=null;
    if(draw && !draw.finished && draw.progress>.82) finishDraw();
  }
  bigTicket.addEventListener("pointerup",endDrag);
  bigTicket.addEventListener("pointercancel",endDrag);

  // 설정: 행사 이름, 등급별 수량/사진. 변경은 별도의 초안에 적용하고 제출 시 새 추첨판을 만든다.
  let draft=null, photoJobs=0, draftVersion=0;
  const settingsDialog=$("settingsDialog");
  const settingError=(message)=>{$("settingsError").textContent=message; $("settingsError").hidden=!message;};
  function updateSettingsTotal(){
    const total=draft.prizes.reduce((n,p)=>n+(Number.isFinite(p.count)?p.count:0),0);
    $("settingsTotal").textContent=total;
  }
  async function compressImage(file){
    if(!file.type.startsWith("image/") || file.size>15*1024*1024) throw new Error("15MB 이하 이미지 파일을 선택해 주세요.");
    const img=new Image(), url=URL.createObjectURL(file);
    try {
      await new Promise((resolve,reject)=>{img.onload=resolve; img.onerror=()=>reject(new Error("사진을 읽을 수 없어요.")); img.src=url;});
      const scale=Math.min(1,640/Math.max(img.naturalWidth,img.naturalHeight));
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      const c=canvas.getContext("2d");
      c.fillStyle="#f7f3e8";c.fillRect(0,0,canvas.width,canvas.height);
      c.drawImage(img,0,0,canvas.width,canvas.height);
      return canvas.toDataURL("image/jpeg",.78);
    } finally { URL.revokeObjectURL(url); }
  }
  function drawSettingsRows(){
    $("titleInput").value=draft.title;
    $("settingsRows").replaceChildren(...draft.prizes.map((p)=>{
      const row=el("div","setting-row rank-"+p.grade);
      const name=el("input");name.type="text";name.value=p.name;name.required=true;name.maxLength=60;name.setAttribute("aria-label",p.grade+"상 상품명");
      name.addEventListener("input",()=>{p.name=name.value;});
      const count=el("input");count.type="number";count.value=p.count;count.min="0";count.max=String(MAX_TICKETS);count.step="1";count.required=true;count.setAttribute("aria-label",p.grade+"상 수량");
      count.addEventListener("input",()=>{p.count=count.value===""?NaN:Number(count.value);updateSettingsTotal();});
      const photo=el("div","setting-photo");
      function photoControls(){
        photo.replaceChildren();
        const label=el("label","upload-btn",p.image?"변경":"사진");
        const file=el("input"); file.type="file";file.accept="image/*";file.setAttribute("aria-label",p.grade+"상 사진 선택");
        label.append(file); photo.append(label);
        if(p.image){
          const remove=el("button","remove-photo","×"); remove.type="button"; remove.setAttribute("aria-label",p.grade+"상 사진 삭제");
          remove.addEventListener("click",()=>{p.image="";photoControls();});
          photo.append(remove);
          const thumb=el("img","photo-thumb");thumb.src=p.image;thumb.alt=p.grade+"상 사진";thumb.addEventListener("error",()=>thumb.remove(),{once:true});photo.append(thumb);
        }
        file.addEventListener("change",async()=>{
          if(!file.files?.length)return;
          const jobVersion=draftVersion;
          photoJobs++; settingError(""); file.disabled=true;
          try{
            const src=await compressImage(file.files[0]);
            if(jobVersion===draftVersion && settingsDialog.open){p.image=src;photoControls();}
          }catch(e){if(jobVersion===draftVersion)settingError(e.message);}
          finally{photoJobs--;}
        });
      }
      photoControls();
      row.append(el("span","setting-grade",p.grade),name,count,photo);
      return row;
    }));
    updateSettingsTotal();
  }
  $("settingsBtn").addEventListener("click",()=>{
    draftVersion++;draft=clone(state.config);settingError("");drawSettingsRows();settingsDialog.showModal();
  });
  $("settingsClose").addEventListener("click",()=>settingsDialog.close());
  $("titleInput").addEventListener("input",e=>{if(draft)draft.title=e.target.value;});
  $("loadDefaults").addEventListener("click",()=>{draftVersion++;draft=clone(defaults);settingError("");drawSettingsRows();});
  $("settingsForm").addEventListener("submit",e=>{
    e.preventDefault();
    if(photoJobs>0){settingError("사진을 처리 중이야. 잠시 후 다시 시도해 주세요.");return;}
    try{
      const clean=normalizeConfig(draft);
      if(history().length>0 && !confirm("현재 추첨 기록을 초기화하고 새 추첨판을 시작할까요?"))return;
      const next=newBoard(clean,state.sound);
      const hadStorage=storageOK;
      if(!persist(next)){
        if(hadStorage){
          settingError("설정을 저장할 수 없어요. 사진 크기나 브라우저 저장 공간을 확인해 주세요.");
          return;
        }
        if(!confirm("저장 기능을 사용할 수 없어요. 새로고침하면 기록이 사라지는 임시 추첨판을 시작할까요?"))return;
      }
      state=next;settingsDialog.close();
      if(storageOK)notice("");render();
    }catch(err){settingError(err.message);}
  });

  $("historyBtn").addEventListener("click",()=>{renderHistory();$("historyDialog").showModal();});
  $("viewHistory").addEventListener("click",()=>{renderHistory();$("historyDialog").showModal();});
  $("historyClose").addEventListener("click",()=>$("historyDialog").close());
  function csvCell(value){
    let str=String(value??"");
    // 스프레드시트에서 입력값을 수식으로 실행하지 않도록 보호.
    if(/^[\s]*[=+\-@\t\r]/.test(str))str="'"+str;
    return '"'+str.replaceAll('"','""')+'"';
  }
  $("downloadHistory").addEventListener("click",()=>{
    const rows=[["추첨순서","티켓번호","등급","상품명","당첨시각"]];
    [...history()].reverse().forEach(t=>rows.push([t.order,stamp(t.id),t.grade+"상",getPrize(t.grade).name,new Date(t.openedAt).toISOString()]));
    const blob=new Blob(["\uFEFF"+rows.map(r=>r.map(csvCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob),a=el("a");
    a.href=url;a.download="lucky-club-history.csv";document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  // 같은 출처의 다른 탭에서 변경된 내용을 반영한다. 동일 순간 다중 추첨은 정적 사이트에서 보장하지 않는다.
  window.addEventListener("storage",e=>{
    if(e.key!==STORAGE || !e.newValue)return;
    try{
      const next=decodeState(e.newValue);
      if(draw && (draw.boardId!==next.boardId || next.tickets[draw.id-1]?.openedAt!==null)) {
        closeDraw();notice("다른 탭의 변경 내용을 반영했어요.");
      }
      if(settingsDialog.open){settingsDialog.close();notice("다른 탭의 변경 내용을 반영했어요.");}
      state=next;render();
    }catch{}
  });
  render();
})();
