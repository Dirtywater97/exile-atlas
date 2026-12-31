const Lab=(function labModule(){
 const R=Research;
 let tab="Discover",query="Power Charge",kind="All",only=false,filter="All",rows=[],limit=12;
 const log=()=>R.entries(B);
 function view(){
  rows=R.catalog(B);
  const tabs=["Discover","Experiments","Agent & Brief"].map(t=>btn(t,"labTab",t,t===tab?"tabBtn on":"tabBtn")).join("");
  content("Theorycrafting Lab",esc(B.name)+" · "+esc(B.asc||B.cls)+" · "+log().length+" experiments saved with this build",
   `<section class="lab"><div class="panelBar"><div class="barGroup">${tabs}</div></div><div id="workspaceLab"></div></section>`);
  if(tab==="Experiments")journal();
  else if(tab==="Agent & Brief"||tab==="Chat brief")share();
  else discover();
 }
 function discover(){
  const active = typeof BuildEval !== "undefined" ? BuildEval.buildContext(B).skills : B.skills.map(g=>g[0]);
  const chips=[...new Set([...active.filter(Boolean).slice(0,6),"Combo","Ice Crystal","Impale","Rage","Power Charge","Freeze"])];
  $("#workspaceLab").innerHTML=`<div class="labline">${input("Search mechanics","labQuery",query)}${select("Source","labKind",["All","Passive","Skill","Support","Unique"],kind)}</div>
  <div class="barInline">${chips.map(c=>btn(esc(c),"labQuery",c,"ghostAct")).join("")}</div>
  <label class="labcheck"><input type=checkbox id=labOnly ${only?"checked":""}> In my build only</label>
  <p>1.0 catalogue · All words must match. Text matches suggest leads. Check restrictions and test compatibility.</p>
  <div id="findings"></div>`;
  function applySearch(){
   query=$("#labQuery").value;kind=$("#labKind").value;only=$("#labOnly").checked;limit=12;results();
  }
  $("#labQuery").oninput=applySearch;
  $("#labKind").onchange=$("#labOnly").onchange=applySearch;
  results();
 }
 function results(){
  const list=R.matches(rows,query,kind,only);
  $("#findings").innerHTML=`<small>${list.length} matches · ${list.filter(r=>r.used).length} in build</small>`+
  (list.length?list.slice(0,limit).map(r=>`<article><small>${r.type}${r.used?" · IN BUILD":""}</small>
  <h3>${esc(r.name)}</h3><p>${esc(r.detail)}</p><div class="barInline">${r.id&&(!N[r.id].a||N[r.id].a===B.asc)?btn("View on tree","node",r.id,"ghostAct"):""}${btn("+ Test interaction","labTest",rows.indexOf(r),"ghostAct accent")}</div></article>`).join(""):"<p>Try fewer words or widen the source filter.</p>")+
  (list.length>limit?btn("Show more","labMore"):"");
 }
 function journal(){
  const records=log();
  $("#workspaceLab").innerHTML=`<div class="labline">${select("Evidence","labEvidence",["All",...R.statuses],filter)}
  ${btn("+ Experiment","labEdit",-1,"gold")}</div><p>Evidence applies to the recorded setup. Verified means observed or documented. Calculated requires a derivation. Theoretical awaits testing. Disproven records a failed test.</p>
  ${!records.length?btn("Load Matt’s wolf experiments","labExamples"):""}
  <div id="journal"></div>`;
  $("#labEvidence").onchange=e=>{filter=e.target.value;journal()};
  $("#journal").innerHTML=records.map((e,i)=>filter!=="All"&&filter!==e.status?"":`<article>
  <small class="${e.status}">● ${e.status} · ${esc(e.patch)}</small><h3>${esc(e.title)}</h3>
  <p>${esc(e.result)}</p><p>${esc(e.source)}</p><div class="barInline">${btn("Edit","labEdit",i,"ghostAct")}${btn("Remove","labRemove",i,"ghostAct")}</div></article>`).join("")||"<p>No experiments in this view.</p>";
 }
 function edit(i,row){
  const e=log()[i]||{title:row?.name||"",status:"Theoretical",source:row?row.type+" • "+row.detail:"",patch:"1.0",result:""};
  modal(i<0?"New experiment":"Edit experiment",input("Interaction","labTitle",e.title)+select("Evidence","labStatus",R.statuses,e.status)+input("Patch","labPatch",e.patch)+
   "<label>Setup, observation or calculation"+area("labResult",e.result)+"</label><label>Source or test conditions"+area("labSource",e.source)+"</label><p id=labErr></p>"+btn("Save experiment","labSave",i,"gold"));
 }
 function save(i){
  const entry=Object.fromEntries(["Title","Status","Patch","Result","Source"].map(k=>[k.toLowerCase(),$("#lab"+k).value.trim()]));
  if(!entry.title||!entry.result||!entry.patch||(!entry.source&&entry.status!=="Theoretical")){
   $("#labErr").textContent="Include an interaction, patch and result. Add evidence for any tested or calculated claim.";return;
  }
  let records=log();
  if(i<0)records.unshift(entry);else records[i]=entry;
  closeModal();tab="Experiments";filter="All";change(()=>B.lab=records);
 }
 function share(){
  $("#workspaceLab").innerHTML=Connection.controls()+Advice.form()+
    '<details><summary>Preview the shared brief</summary><p>The full build is also shared. Gear and notes can include personal text.</p>'+
    area("labBrief",R.brief(B,""))+'<div class="actions">'+btn("Copy brief","labCopy","","gold")+btn("Download text","labFile")+'</div><p id=labNotice></p></details>';
  $("#labBrief").readOnly=true;
  Advice.bind();
  // The local bridge and static Pages bundle have no signed-in snapshot store.
  const host = location.hostname;
  if (location.protocol === "file:" || /^(localhost|127\.[\d.]+|\[::1\])$|\.github\.io$/i.test(host)) {
    for (const action of ["saveRemote", "refreshRemote", "removeRemote"]) {
      document.querySelector('#workspaceLab [data-a="' + action + '"]').hidden = true;
    }
    $("#remoteStatus").textContent = "Remote snapshots require the signed-in Worker. Copy Build Snapshot is available here.";
  } else {
    Connection.request();
  }
 }
 return {view,actions:{
  context:()=>{tab="Agent & Brief";go("Lab")},
  contextLog:()=>{tab="Experiments";go("Lab")},
  druidContext:Advice.fill,carryContext:Advice.carry,
  labTestRecord:r=>edit(-1,{name:r.title,type:r.kind,detail:r.detail}),
  labTab:t=>{tab=t;view()},
  labQuery:s=>{kind="All";query=s;limit=12;discover()},
  labMore:()=>{limit+=12;results()},
  labTest:v=>edit(-1,rows[+v]),labEdit:v=>edit(+v),labSave:v=>save(+v),
  labExamples:()=>{filter="All";change(()=>B.lab=structuredClone(R.examples))},
  labRemove:v=>{if(confirm("Remove this experiment?"))change(()=>B.lab=log().filter((_,i)=>i!==+v))},
  labCopy:async()=>{const a=$("#labBrief");try{await navigator.clipboard.writeText(a.value);$("#labNotice").textContent="Copied."}catch{a.select();$("#labNotice").textContent="Copy the selected text manually."}},
  labFile:()=>download("Atlas-research.txt",$("#labBrief").value)
 }};
})();
