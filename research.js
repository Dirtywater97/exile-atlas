const Research = (function research(){
const statuses = ["Theoretical","Verified","Calculated","Disproven"];
const examples = [
 ["Frozen Locus → Shred","Verified","Matt’s boss test","Breaking the crystal with Shred produced fragments without first freezing the boss."],
 ["Frost Wall → Shred","Verified","Matt’s crystal test","Breaking the wall also produced fragments. Compare time to first fragment against Frozen Locus."],
 ["Shred → Tempest Bell combo","Disproven","Matt’s tested setup","Shred did not build the combo needed for Tempest Bell. Retest if ascendancy or supports change."],
 ["Pounce wolf survival","Verified","Matt’s boss test","A boss killed the summoned wolves in one hit. Measure uptime before relying on conditional defence."],
 ["Rend → Shred impale extraction","Theoretical","Proposed test","Compare Rend into Shred with and without a crystal. Check whether fragment hits extract impales separately."]
].map(([title,status,source,result])=>({title,status,source,result,patch:"1.0"}));
function entries(b){
 return Array.isArray(b.lab)?b.lab.filter(e=>e&&statuses.includes(e.status)&&["title","source","result","patch"].every(k=>typeof e[k]==="string")):[];
}
function catalog(b){
 const linked=new Set(b.skills.flat()), equipped=Object.values(b.gear).join("\n").toLowerCase();
 const rows=[];
 function add(type,name,detail,used,id){
  rows.push({type,name,detail,used,id,text:[name,detail].join(" ").toLowerCase()});
 }
 for(const [name,type,tags,,desc] of G)
  add(type.includes("Support")?"Support":"Skill",name,[type,tags,desc].filter(Boolean).join(" · "),linked.has(name));
 for(const [name,slot,base,mods] of U)
  add("Unique",name,[slot,base,...mods].join(" · "),equipped.split("\n").some(l=>l.trim()===name.toLowerCase()));
 for(const n of L)if(n.k!=="start"&&n.name)
  add("Passive",n.name,[n.a,...n.stats].filter(Boolean).join(" · "),active.has(n.id),n.id);
 return rows;
}
function matches(rows,q,type,only){
 const terms=q.toLowerCase().trim().split(/\s+/);
 return rows.filter(r=>(!only||r.used)&&(type==="All"||type===r.type)&&terms.every(t=>r.text.includes(t==="impale"?"impal":t)))
 .sort((a,b)=>Number(b.used)-Number(a.used)||Number(b.name.toLowerCase().includes(terms.join(" ")))-Number(a.name.toLowerCase().includes(terms.join(" ")))||a.name.localeCompare(b.name));
}
function brief(b,question){
 return [`PoE 2 • ${b.name} • ${b.cls} ${b.asc} • Level ${b.level||"unknown"}`,
 question||b.advice?.question||"Which interaction should I test next and what would disprove it?",
 Advice.report(b),"Skill groups",...b.skills.map(g=>g.join(" → ")),"Equipment",...Object.entries(b.gear).map(([s,x])=>s+" — "+x),
 "Allocated passives",...b.ids.map(i=>i+" "+N[i].name+" — "+N[i].stats.join(", ")),
 "Build notes",b.notes,"Experiments (scoped to the recorded setup)",
 ...entries(b).map(e=>`[${e.status} • ${e.patch}] ${e.title} — ${e.result} (${e.source})`),
 "Check patch and support compatibility. Distinguish observations from hypotheses."].join("\n");
}
return {statuses,examples,entries,catalog,matches,brief};
})();
