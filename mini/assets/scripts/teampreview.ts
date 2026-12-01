import type { BattleScene } from "./battlescene";
import { castTargetsLabel, playSkillReport, type CasterStats, type SkillReport } from "./skillreport";
import { fileUrl, hasFile } from "./cdn";

interface TeamSlot { pos: number; hero: number; star: number }
export interface TeamAction { action: "start" | "next" | "cast"; members?: TeamSlot[]; actor?: number; skill?: number }
interface Choice { hero: number; name: string; stars: number[] }
interface Member extends TeamSlot { name: string; level: number; before: CasterStats; after: CasterStats; acted: boolean; skills: {id:number; name:string; ready:boolean; reason?:string}[] }
interface Impact { pos: number; off: CasterStats; on: CasterStats; damageOff: number; damageOn: number; lossOff: number; lossOn: number }
interface Trace { owner: number; skill: number; name: string; events?: {event:string;pos:number;detail:string}[]; impacts?: Impact[] }
interface TeamReport { members: Member[]; traces: Trace[]; actor: number; next: number; result?: string }
export type TeamReplay = SkillReport & { team: TeamReport };
export type TeamRequest = (action:TeamAction,snapshot:string)=>Promise<TeamReplay>;
const number = (v:number)=>v.toLocaleString("zh-CN");
const attrs: [keyof CasterStats,string][] = [["hp","生命"],["maxHp","生命上限"],["attack","攻击"],["defense","防御"],["speed","速度"],["crit","暴击率"],["damageBonus","增伤"],["mitigation","免伤"],["critDamage","暴击伤害"],["dodge","闪避"]];
function change(name:string,before:number,after:number,suffix=""){
  const n=after-before;
  return name+" "+number(before)+suffix+" → "+number(after)+suffix+"（"+(n>0?"+":"")+number(n)+suffix+"）";
}
function statsChanged(a:CasterStats,b:CasterStats){
  return attrs.flatMap(([key,label])=>{
    const off=a[key]??0,on=b[key]??0;
    if(off===on) return [];
    const scaled=key==="crit"||key==="critDamage";
    return [change(label,scaled?off/10:off,scaled?on/10:on,scaled||["mitigation","dodge","damageBonus"].includes(key)?"%":"")];
  });
}
function el<K extends keyof HTMLElementTagNameMap>(tag:K,value="",cls=""){
  const n=document.createElement(tag); n.textContent=value; n.className=cls;return n;
}
const loc=(pos:number)=>(pos<=9?"我方":"敌方")+pos+"号位";
export const publishedTeam:TeamRequest=async(q,snapshot)=>{
  const params=new URLSearchParams({bid:"545301",training:JSON.stringify({team:q,snapshot})});
  const r=await fetch("/loginapi/client/skills/preview?"+params,{cache:"no-store"});
  if(!r.ok)throw Error((await r.text()).trim()||"对战请求失败");
  return r.json();
};

export function teamPreview(scene:BattleScene, initial:{hero?:number;star?:number}, back:()=>void, request:TeamRequest=publishedTeam){
 const root=el("section","","team-preview");root.setAttribute("aria-label","组队试战");
 root.innerHTML=`<style>
.team-preview{position:fixed;z-index:8;inset:0;margin:auto;width:min(100%,max(320px,56.25dvh));font:14px/1.4 system-ui,sans-serif;color:#fff4de;font-variant-numeric:tabular-nums;text-align:left;pointer-events:none;box-sizing:border-box;--edge:#ac8656;--paper:#34251ef7;--gold:#f4d794;--muted:#e0c9ab}
.team-preview *{box-sizing:border-box}.team-preview [hidden]{display:none!important}.team-preview header,.team-preview .tools,.team-preview .pane{pointer-events:auto;background:var(--paper);border:1px solid var(--edge);border-radius:8px}.team-preview header{position:absolute;top:max(6px,env(safe-area-inset-top));left:6px;right:6px;padding:7px 9px;display:flex;align-items:center;gap:6px}.team-preview h2,.team-preview h3,.team-preview h4,.team-preview p{margin:0}.team-preview h2{font-size:17px;flex:1}.team-preview h3{font-size:16px}.team-preview h4{font-size:14px;color:var(--gold)}.team-preview button,.team-preview select,.team-preview input{font:inherit;color:inherit;background:#50392a;border:1px solid var(--edge);border-radius:5px;min-height:39px;min-width:0;padding:4px 7px}.team-preview button{cursor:pointer}.team-preview button.primary{background:#efd199;color:#332719;border-color:#efd199;font-weight:700}.team-preview :focus-visible{outline:2px solid #ffdf92;outline-offset:2px}.team-preview button:disabled,.team-preview select:disabled{opacity:.5}.team-preview .pane{position:absolute;top:calc(max(6px,env(safe-area-inset-top)) + 59px);left:6px;right:6px;bottom:max(8px,env(safe-area-inset-bottom));padding:12px;overflow:auto;overscroll-behavior:contain}.team-preview .tools{position:absolute;left:6px;right:6px;bottom:max(8px,env(safe-area-inset-bottom));padding:8px;display:grid;gap:5px}.team-preview .pair,.team-preview .commands,.team-preview .line{display:flex;gap:6px;align-items:center}.team-preview .pair>label{flex:1;min-width:0;font-size:12px}.team-preview .pair select{display:block;width:100%}.team-preview .commands>*{flex:1}.team-preview .muted{color:var(--muted);font-size:12px}.team-preview .line{justify-content:space-between}.team-preview .selector{margin:8px 0 6px;width:100%}.team-preview .slot{display:grid;grid-template-columns:3.2em minmax(0,1fr) 4.4em;align-items:center;gap:5px;margin:4px 0}.team-preview .slot span{white-space:nowrap;color:var(--muted);font-size:12px}.team-preview .side{margin:10px 0 15px}.team-preview .actions{display:flex;gap:8px;margin-top:8px}.team-preview .actions button:first-child{flex:1}.team-preview .trigger,.team-preview .fighter{padding:8px 0;border-bottom:1px solid #73583f}.team-preview .trigger p,.team-preview .fighter p{color:#eedcc4;font-size:13px;overflow-wrap:anywhere}.team-preview .results select{max-width:100%;width:100%;margin:8px 0}.team-preview summary{cursor:pointer;color:var(--gold);padding:6px 0}.team-preview .entries p+p,.team-preview .trigger h4+p{margin-top:4px}.team-preview .trigger .delta{color:var(--gold)}.team-preview .message{color:#ffe7aa}.team-preview .message:empty{display:none}.team-preview .portrait{width:32px;height:32px;object-fit:contain;vertical-align:middle;margin-right:5px}.team-preview .error{color:#ffcfac}.team-preview input::placeholder{color:#d8be9e}
</style><header><h2>组队试战</h2><button class="edit">阵容</button><button class="log">战报</button><button class="exit">返回</button></header><div class="pane setup"><h3>选择对战阵容</h3><label class="muted">搜索英雄<input class="selector" type="search" placeholder="英雄名称或编号"></label><div class="sides"></div><p class="muted">每方 1 至 5 人，按所选星级携带技能。英雄使用最高 50 级的无装备属性。</p><div class="actions"><button class="primary start">开始对战</button><button class="cancel">返回对战</button></div><p role="status" class="error"></p></div><div class="tools" hidden><p class="message" aria-live="polite"></p><div class="pair"><label>出手英雄<select name="actor"></select></label><label>释放技能<select name="move"></select></label></div><div class="commands"><button class="primary cast">释放技能</button><button class="next">下一位行动</button><button class="auto">自动对战</button></div></div><div class="pane results" hidden><div class="line"><h3>对战记录</h3><button class="close-log">收起战报</button></div><select aria-label="查看行动记录"></select><div class="entries"></div></div>`;
 document.body.appendChild(root);
 const get=<T extends HTMLElement>(q:string)=>root.querySelector<T>(q)!;
 const setup=get(".setup"),tools=get(".tools"),results=get(".results"),sides=get(".sides"),entries=get(".entries"),status=get(".message"),err=get(".error");
 const actor=get<HTMLSelectElement>('[name="actor"]'),move=get<HTMLSelectElement>('[name="move"]'),historyChoice=get<HTMLSelectElement>(".results select");
 const btn=(name:string)=>get<HTMLButtonElement>("."+name);
 let choices:Choice[]=[],formation:TeamSlot[]=[],history:TeamReplay[]=[],battle:TeamReplay|null=null,busy=false,disposed=false,automatic=false,timer:ReturnType<typeof setTimeout>|undefined;
 const cells=[4,1,7,2,8], find=(id:number)=>choices.find(h=>h.hero===id);
 function lineup(){
   const term=get<HTMLInputElement>(".selector").value.trim().toLowerCase(); sides.replaceChildren();
   for(const enemy of [false,true]){
    const group=el("div","","side"),line=el("div","","line");
    const used=formation.filter(s=>(s.pos>9)===enemy);
    line.append(el("h4",(enemy?"敌方":"我方")+"阵容"),el("span",used.length+" / 5","muted"));group.append(line);
    let blanks=0;
    for(const cell of cells){
     const pos=cell+(enemy?9:0),slot=formation.find(x=>x.pos===pos);
     if(!slot && ++blanks>1) continue;
     const row=el("div","","slot"),hero=el("select"),star=el("select");
     hero.setAttribute("aria-label",loc(pos)+"英雄");star.setAttribute("aria-label",loc(pos)+"星级");
     hero.add(new Option(slot?"移出阵容":"添加英雄","0"));
     for(const h of choices){if(h.hero!==slot?.hero && term && !h.name.toLowerCase().includes(term) && !String(h.hero).includes(term))continue;hero.add(new Option(h.name,String(h.hero)))}
     hero.value=String(slot?.hero??0);
     const h=find(slot?.hero??0);for(const n of h?.stars??[])star.add(new Option(n+"星",String(n)));star.value=String(slot?.star??0);star.disabled=!slot;
     hero.onchange=()=>{formation=formation.filter(x=>x.pos!==pos);const who=find(Number(hero.value));if(who)formation.push({pos,hero:who.hero,star:who.stars[0]});lineup()};
     star.onchange=()=>{if(slot)slot.star=Number(star.value)};
     row.append(el("span",pos+"号位"),hero,star);group.append(row);
    }
    sides.append(group)
   }
   btn("start").disabled=busy||!formation.some(x=>x.pos<=9)||!formation.some(x=>x.pos>9);
 }
 function view(which:"setup"|"battle"|"log"){
  setup.hidden=which!=="setup";tools.hidden=which!=="battle";results.hidden=which!=="log";btn("cancel").hidden=!battle;btn("log").disabled=!battle;btn("edit").disabled=which==="setup"||busy;
 }
 function stopAuto(){automatic=false;clearTimeout(timer);btn("auto").textContent="自动对战"}
 function controls(){
  if(!battle)return;
  const report=battle.team,alive=report.members.filter(m=>m.after.hp>0&&!m.acted);const chosen=Number(actor.value);
  actor.replaceChildren(...alive.map(m=>new Option(loc(m.pos)+" "+m.name,String(m.pos))));
  actor.value=String(alive.find(m=>m.pos===chosen)?.pos??report.next??0);
  const who=alive.find(m=>m.pos===Number(actor.value)),old=Number(move.value);
  const opts=who?.skills??[];move.replaceChildren(...opts.map(s=>{const o=new Option(s.name+(s.reason?" · "+s.reason:""),String(s.id));o.disabled=!s.ready;return o}));
  move.value=String(opts.find(s=>s.id===old&&s.ready)?.id??opts.find(s=>s.ready)?.id??0);
  actor.disabled=move.disabled=busy||automatic||!!report.result;
  btn("cast").disabled=busy||automatic||!!report.result||!who||!Number(move.value);btn("next").disabled=busy||automatic||!!report.result;
  btn("next").textContent=report.next?"下一位行动":"进入下一回合";btn("auto").disabled=!!report.result;btn("edit").disabled=busy;
 }
 function memberName(r:TeamReport,p:number){const m=r.members.find(m=>m.pos===p);return m?loc(p)+" "+m.name:loc(p)}
 function hitSummary(r:TeamReplay, hits=r.statistics?.hitPositions){
  if(!hits?.length)return r.statistics?castTargetsLabel(r.statistics):"";
  return "命中对方 "+hits.length+" 人 · "+hits.map(pos=>memberName(r.team,pos)).join("、");
 }
 function actionName(r:TeamReplay){return "第 "+r.roundNumber+" 回合 · "+(r.team.actor?memberName(r.team,r.team.actor)+" · ":"")+r.name}
 function renderLog(index=0){
  const r=history[index];if(!r)return;
  entries.replaceChildren();
  if(r.team.actor && r.statistics) {
   const damaged=r.statistics.rows.filter(row=>(row.pos<=9)!==(r.team.actor<=9)&&row.damage>0);
   entries.append(el("p","技能"+hitSummary(r)),el("p","本次行动（含被动） · "+damaged.length+" 名对手受伤 · 总伤害 "+number(r.statistics.totalDamage)+" · 扣血 "+number(r.statistics.totalHpLoss??0)));
  }
  for(const tr of r.team.traces){
   const item=el("section","","trigger");item.append(el("h4",memberName(r.team,tr.owner)+" · "+tr.name));
   for(const e of tr.events??[])item.append(el("p",e.event+" · "+memberName(r.team,e.pos)+" · "+e.detail));
   for(const v of tr.impacts??[]){
    const values=statsChanged(v.off,v.on);
    if(v.damageOff!==v.damageOn)values.push(change("所受伤害",v.damageOff,v.damageOn));
    if(v.lossOff!==v.lossOn)values.push(change("实际扣血",v.lossOff,v.lossOn));
    if(values.length)item.append(el("p",memberName(r.team,v.pos)+" · 关闭 → 启用 · "+values.join("，"),"delta"));
   }
   entries.append(item);
  }
  if(!r.team.traces.length)entries.append(el("p","本次没有被动触发或改变本次伤害。","muted"));
  const detail=el("details");detail.open=true;detail.append(el("summary","双方英雄属性"));
  for(const m of r.team.members){const line=el("div","","fighter"),name=el("h4",loc(m.pos)+" "+m.name+" · "+m.star+"星"+(m.after.hp===0?" · 阵亡":""));const key="icons/head/"+m.hero+".webp";
   if(hasFile(key)){const img=el("img","","portrait");img.alt="";img.src=fileUrl(key);name.prepend(img)}
   line.append(name,el("p","生命 "+number(m.after.hp)+" / "+number(m.after.maxHp)+" · 攻击 "+number(m.after.attack)+" · 防御 "+number(m.after.defense)+" · 速度 "+number(m.after.speed)));
   const diff=statsChanged(m.before,m.after);if(diff.length) line.append(el("p","本次变化 · "+diff.join("，")));
   detail.append(line);
  }entries.append(detail);
 }
 async function perform(q:TeamAction){
  if(busy||disposed)return; busy=true;err.textContent="";btn("start").disabled=true;controls();
  try{
   const r=await request(q,q.action==="start"?"":battle?.snapshot??"");if(disposed)return;
   const old=q.action==="start"?[]:history;
   history=[r,...old].slice(0,120);battle=r;controls();
   historyChoice.replaceChildren(...history.map((v,i)=>new Option(actionName(v),String(i))));renderLog();
   if(!results.hidden && q.action!=="start") view("log");else view("battle");
   status.textContent=actionName(r)+" · "+(r.team.actor?"释放中":"双方就位");
   await playSkillReport(scene,r,()=>!disposed,hits=>{status.textContent=actionName(r)+" · "+hitSummary(r,hits)});
   if(disposed)return;
   const n=r.team.traces.length;
   status.textContent=(r.team.result?r.team.result+" · ":"")+actionName(r)+(r.team.actor?" · "+hitSummary(r):"")+" · "+n+" 项被动生效";
   if(r.team.result)stopAuto();
  }catch(e){if(!disposed){const msg=e instanceof Error?e.message:String(e);err.textContent=status.textContent=msg;stopAuto()}}
  finally{busy=false;if(!disposed){controls();lineup();if(automatic&&!battle?.team.result)timer=setTimeout(()=>void perform({action:"next"}),350)}}
 }
 function destroy(){disposed=true;stopAuto();root.remove();scene.stop()}
 btn("exit").onclick=()=>{destroy();back()};btn("close-log").onclick=()=>view("battle");btn("edit").onclick=()=>{stopAuto();view("setup");lineup()};btn("cancel").onclick=()=>view("battle");
 btn("log").onclick=()=>{stopAuto();historyChoice.value="0";renderLog();view("log");controls()};historyChoice.onchange=()=>renderLog(Number(historyChoice.value));
 btn("start").onclick=()=>void perform({action:"start",members:formation.map(s=>({...s}))});btn("cast").onclick=()=>void perform({action:"cast",actor:Number(actor.value),skill:Number(move.value)});btn("next").onclick=()=>void perform({action:"next"});
 btn("auto").onclick=()=>{if(automatic){stopAuto();controls();return}automatic=true;btn("auto").textContent="暂停";controls();if(!busy)void perform({action:"next"})};
 actor.onchange=controls; get<HTMLInputElement>(".selector").oninput=lineup;view("setup");btn("start").disabled=true;
 async function load(){
  try{const res=await fetch("/loginapi/client/skills/preview?roster=1");if(!res.ok)throw Error("无法加载英雄列表");choices=await res.json();if(disposed)return;
   const ids=[initial.hero??70502,70514,70522,10505],positions=[4,1,13,10];
   formation=ids.flatMap((id,i)=>{const h=find(id);if(!h)return [];return [{hero:id,pos:positions[i],star:(i===0&&initial.star&&h.stars.includes(initial.star))?initial.star:h.stars[0]}]});
   lineup()
  }catch(e){if(!disposed){err.textContent=String(e);const retry=el("button","重新加载英雄");retry.onclick=()=>{retry.remove();void load()};err.append(retry)}}
 }void load();
 return {destroy};
}
