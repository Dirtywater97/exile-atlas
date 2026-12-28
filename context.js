const Advice = (() => {
  const fields = {
    question: ['Decision to make', 'Which change should I make next?'],
    goal: ['Build goal', 'What should this character feel like?'],
    limits: ['Constraints & budget', 'Required skills, buttons, currency, trade or SSF'],
    loop: ['Current rotation & weapon sets', 'Mapping vs bosses, swaps, charges, Rage and buff uptime'],
    target: ['Planned changes', 'Future gear, passives and untested interactions'],
    readings: ['In-game measurements', 'Life / ES, resistances, crit, mana, Spirit, trigger rate and target tested'],
    friction: ['What feels wrong?', 'Deaths, downtime, costs or clunky setup'],
    alternatives: ['Alternatives & rejected ideas', 'What did you try? Why did you move on?']
  };
  const preset = {
    question:'Does adding Sandblast improve Cast on Critical enough to justify the sword swap? Compare against Shred alone on a lone boss.',
    goal:'Melee-first Druid with automatic magic. Keep the fast frost wolf feel, strong boss damage and recovery.',
    limits:'Few buttons. Prefer gear or passive solutions that leave damage links free. Compare the cost in points, Spirit and sockets.',
    target:'Oracle with Forced Outcome and The Unseen Path. Test Shred with Cast on Critical → Frost Wall. Check Sandblast persistence after swapping, energy per second, mana sustain and whether triggered walls generate fragments.',
    alternatives:'Lunar Assault felt smoother than Ice Nova or a ranged swap. Frozen Locus gave immediate fragments against bosses. Martial Artist wolf had awkward Rage access.'
  };
  const value=(b,k)=>typeof b.advice?.[k]==='string'?b.advice[k]:'';
  function report(b){
    const lines=['Build status • '+(value(b,'stage')||'Unclassified')+' • '+(value(b,'patch')||'Patch unconfirmed'),
      'Import date • '+(b.importedAt||'Unknown')+' • Source • '+(b.source||'Local planner')];
    for(const [k,[label]] of Object.entries(fields)) if(value(b,k))lines.push(label+' — '+value(b,k));
    const missing=Object.keys(fields).filter(k=>!value(b,k)).map(k=>fields[k][0]);
    if(missing.length)lines.push('Unreported • '+missing.join(', '));
    if (b.shortlist) lines.push(Shortlist.brief(b));
    lines.push(AtlasAnalysis.brief(b),Bench.describe(b),...Bench.compare(b).map(s=>'Run B minus A • '+s));
    if(Array.isArray(b.skillDetails))for(const [i,d] of b.skillDetails.entries()){
      if(JSON.stringify(d.names)===JSON.stringify(b.skills[i]))lines.push('Imported group '+(i+1)+' • '+JSON.stringify(d));
    }
    const gems=new Set(b.skills.flat());
    lines.push('Atlas 1.0 gem reference • descriptions only, no guarantee of compatibility or proc ownership');
    for(const name of gems){
      const matches=G.filter(g=>g[0]===name);
      lines.push(name+' — '+(matches.length===1?[matches[0][2],matches[0][4]].join(' · '):matches.length?'Variants to check • '+matches.map(g=>g[1]+' '+g[2]).join(' / '):'Missing from reference'));
    }
    return lines.join('\n');
  }
  function diff(prev,b){
    if(!prev)return '';
    const changes=[];
    for(const k of ['name','level','cls','asc','skills','gear','shortlist','lab','notes','advice','budget','importedAt','source','optimizer','bench','skillDetails'])
      if(JSON.stringify(prev[k])!==JSON.stringify(b[k]))changes.push(({lab:'experiments',advice:'context'})[k]||k);
    const n=b.ids.filter(i=>!prev.ids.includes(i)).length,m=prev.ids.filter(i=>!b.ids.includes(i)).length;
    if(n||m)changes.push('passives +'+n+' / −'+m);
    return changes.length?'Different from shared copy · '+changes.join(', '):'Build and context match the shared copy';
  }
  let shared;
  function compare(b){shared=b;const el=$('#contextDiff');if(el)el.textContent=diff(b,B)}
  function form(){
    const options=db.builds.map((x,i)=>x===B?'':'<option value="'+i+'">'+esc(x.name)+' · '+esc(x.asc||x.cls)+'</option>').join('');
    const transfer=options?'<details><summary>Bring forward an earlier build’s goals and tests</summary><select id="historyBuild" aria-label="Earlier build">'+options+'</select><p>Fills missing goals, constraints and alternatives. Adds prior experiments with their source build. Leaves measurements, gear and plans alone.</p>'+btn('Bring forward','carryContext')+'</details>':'';
    return '<article id="adviceForm"><small>BUILD CONTEXT · SAVED LOCALLY</small><h3>What should we solve?</h3><p>Included when you copy a build snapshot or save a remote snapshot. Local MCP agents read your active build automatically. Leave unknown values blank.</p>'+
      '<div class="adviceGrid">'+select('Build status','ctx-stage',['Unclassified','Current character','Leveling plan','Endgame target','Experiment'],value(B,'stage'))+
      input('Game patch','ctx-patch',value(B,'patch'))+
      Object.entries(fields).map(([k,[title,hint]])=>'<label>'+title+'<textarea maxlength="1500" id="ctx-'+k+'" placeholder="'+esc(hint)+'">'+esc(value(B,k))+'</textarea></label>').join('')+
      '</div><div class="actions">'+btn('Fill empty fields from Druid discussion','druidContext')+btn('Experiments ('+Research.entries(B).length+')','contextLog')+'</div><p id="profileStatus" role="status"></p>'+transfer+'</article>';
  }
  function update(){
    B.advice=Object.fromEntries(['stage','patch',...Object.keys(fields)].map(k=>[k,$('#ctx-'+k).value]));
    persist();compare(shared);
    $('#labBrief').value=Research.brief(B,'');
    $('#confirmRemote').innerHTML='';
  }
  function bind(){shared=null;$('#adviceForm').oninput=update}
  function fill(){
    for(const [k,v] of Object.entries(preset))if(!$('#ctx-'+k).value.trim())$('#ctx-'+k).value=v;
    update();$('#profileStatus').textContent='Druid discussion added to empty fields. Check that the active character is correct before sharing.';
  }
  function carry(){
    const prior=db.builds[Number($('#historyBuild').value)];
    for(const k of ['goal','limits','alternatives'])if(!$('#ctx-'+k).value.trim())$('#ctx-'+k).value=value(prior,k);
    const records=Research.entries(B),before=records.length;
    for(const e of Research.entries(prior)){
      if(records.some(x=>x.patch===e.patch&&x.title===e.title&&x.result===e.result&&x.status===e.status))continue;
      records.push({...e,source:'Prior setup · '+prior.name+' · '+e.source});
    }
    B.lab=records;
    update();
    $('#profileStatus').textContent='Filled empty preferences and added '+(records.length-before)+' experiments.';
    $('[data-a="contextLog"]').textContent='Experiments ('+records.length+')';
  }
  return {form,bind,report,compare,diff,fill,value,carry};
})();
