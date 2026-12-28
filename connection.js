const Connection = (() => {
 let pending, revision=null;
 function controls(){
  const bridgeOnline = typeof AtlasBridge !== "undefined" && AtlasBridge.isAvailable && AtlasBridge.isAvailable();
  const propCount = typeof AtlasBridge !== "undefined" && AtlasBridge.getProposals ? AtlasBridge.getProposals().length : 0;
  const bridgeLine = bridgeOnline
    ? '<span class="mcpDot on" aria-hidden="true"></span><b>Local MCP Bridge connected</b> · syncing live build' + (propCount ? ' · ' + propCount + ' pending proposal' + (propCount === 1 ? '' : 's') : '')
    : '<span class="mcpDot" aria-hidden="true"></span><b>Local MCP Bridge offline</b> · run <code>npm run dev</code> for live agent sync &amp; proposals';
  return '<article><small>✦ AGENT &amp; MCP BRIDGE</small><h3>'+esc(B.name)+'</h3>'+
    '<div class="mcpStatusStrip">'+bridgeLine+'</div>'+
    '<p class="mutedSmall">Provider-agnostic: works with Orca, Claude, Codex, Gemini, ChatGPT, or any MCP client via <code>mcp/server.mjs</code>, or copy the full build snapshot below for any AI.</p>'+
    '<div class="actions">'+btn("Copy Build Snapshot","copyAgentSnapshot","","gold")+btn("Save remote snapshot","saveRemote")+btn("Check for draft","refreshRemote")+btn("Remove snapshot","removeRemote")+'</div>'+
    '<p id="agentCopyStatus" role="status"></p>'+
    '<p id="remoteStatus" role="status"></p><p id="contextDiff"></p><div id=proposal></div><div id=confirmRemote></div>'+
    '<p>Includes this build, gear, shortlisted items, context and tests. My builds stays local. New remote saves keep any pending draft.</p></article>';
 }
 function badge(draft){
   const el=$("#contextBtn");
   if(!el)return;
   if(el.setAttribute){
     el.innerHTML='<span class="apSparkle" aria-hidden="true">✦</span>'+(draft?"Draft ready":"Agent");
   }else{
     el.textContent=draft?"✦ Draft ready":"✦ Agent";
   }
   el.classList?.toggle("ready",!!draft);
 }
 async function check(){
   const current=sequence;
   try{const result=await api("GET");if(current===sequence)badge(result.draft)}catch{}
 }
 async function api(method){
  const response=await fetch("/api/snapshot",{
   method,cache:"no-store",signal:AbortSignal.timeout(15000),
   headers:{"Content-Type":"application/json","X-Atlas-Action":"snapshot"},
   body:method==="POST"?JSON.stringify({revision,brief:Research.brief(B,""),build:B}):undefined
  });
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data||!("saved" in data)){
   throw Error(data?.error||("Snapshot request failed (HTTP "+response.status+"). Reopen Atlas while signed in and retry."));
  }
  return data;
 }
 let sequence=0;
 async function request(method="GET",approved=false){
  const status=$("#remoteStatus");
  if(!status)return;
  if(status.dataset.writing){
   status.textContent="Still saving changes. Please wait…";
   return;
  }
  const ticket=++sequence;
  const prompt=$("#confirmRemote");
  prompt.innerHTML="";
  if(method==="DELETE"&&!approved){
   prompt.innerHTML="<p>Remove the shared snapshot and draft? Your local build stays intact.</p>"+btn("Remove now","deleteApproved")+btn("Cancel","refreshRemote");
   return;
  }
  if(method!=="GET")status.dataset.writing="yes";
  status.textContent=method==="POST"?"Saving "+B.name+"…":method==="DELETE"?"Removing snapshot…":"Checking snapshot…";
  try{
   if(method==="POST"&&!approved){
    const previous=await api("GET");
    revision=previous.revision??null;
    if(previous.saved){
     status.textContent="Already shared · "+previous.name;
     prompt.innerHTML="<p>Keep the draft and replace the shared snapshot with "+esc(B.name)+"?</p>"+btn("Replace snapshot","replaceApproved","","gold")+btn("Cancel","refreshRemote");
     return;
    }
   }
   const response=await api(method);
   const result=method==="GET"?response:await api("GET");
   if(ticket!==sequence)return;
   if(response.saved!==result.saved || (method==="POST"&&!result.saved))throw Error("Could not verify the change. Check for draft before retrying.");
   if(!status.isConnected && status.isConnected!==undefined)return;
   pending=result.draft;
   badge(pending);
   if(typeof Advice!=="undefined")Advice.compare(result.build);
   $("#proposal").innerHTML=pending?"<h3>"+esc(pending.build.name)+"</h3><p>"+esc(pending.summary)+"</p>"+btn("Open draft as new build","reviewRemote","","gold"):"<p>No pending draft. You can still share this build.</p>";
   status.textContent=result.saved?"✓ Saved snapshot · "+result.name+" · "+new Date(result.saved).toLocaleString():result.local?"Local workstation active — MCP agents read your live build automatically.":"No remote snapshot saved.";
  }catch(err){
   if(ticket===sequence)status.textContent="Could not "+(method==="GET"?"check":method==="POST"?"save":"remove")+" snapshot. "+err.message;
  }finally{if(method!=="GET")delete status.dataset.writing}
 }
 return {controls,request,check,actions:{
  copyAgentSnapshot:async()=>{
   const text=typeof Research!=="undefined"&&Research.brief?Research.brief(B,""):JSON.stringify(B,null,2);
   const st=$("#agentCopyStatus");
   try{
    await navigator.clipboard.writeText(text);
    if(st)st.textContent="✓ Copied full build snapshot for any AI assistant.";
   }catch{
    const a=$("#labBrief");
    if(a){a.value=text;a.select();try{document.execCommand("copy")}catch{}}
    if(st)st.textContent="Snapshot ready in Preview brief below (select & copy).";
   }
  },
  refreshRemote:()=>request(),saveRemote:()=>request("POST"),
  replaceApproved:()=>request("POST",true),removeRemote:()=>request("DELETE"),
  deleteApproved:()=>request("DELETE",true),
  reviewRemote:()=>{
   try{addBuild(validate(structuredClone(pending.build)))}catch{alert("Invalid build draft. Ask for a corrected copy.")}
  }
 }};
})();
