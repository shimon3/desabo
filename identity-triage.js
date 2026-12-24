/* Explicit local batch triage, usable with or without imported recommendations. */
(function(root){
  "use strict";
  const I=root.DesaboIdentity,C=root.DesaboIdentityImport,A=root.DesaboIdentityAssist;
  const actions=Object.freeze(["keep","reviewClosure","reviewBilling"]);
  // Protect previous user decisions and known sensitive services from bulk reclassification.
  const eligible=r=>C.untouched(r)&&r.priority!=="critical"&&r.recommendation?.priority!=="critical"&&r.recommendation?.category!=="secure"&&!A.find(r.domain)?.sensitive;
  function apply(state,viewIds,decisions,now=Date.now()){
    // Scope is frozen by the caller when opening the filtered view. No mutation or implicit defaults.
    if(!Array.isArray(viewIds)||!viewIds.length||viewIds.length>C.MAX_ROWS||new Set(viewIds).size!==viewIds.length||
       !Array.isArray(decisions)||!decisions.length||decisions.length>viewIds.length)throw new Error("selection");
    const allowed=new Set(viewIds),seen=new Set();
    for(const id of viewIds){
      if(typeof id!=="string"||!Object.hasOwn(state.records,id)||!eligible(state.records[id]))throw new Error("protected");
    }
    for(const item of decisions){
      if(!item||typeof item.id!=="string"||!allowed.has(item.id)||seen.has(item.id)||!actions.includes(item.action))throw new Error("selection");
      seen.add(item.id);
    }
    const next=JSON.parse(JSON.stringify(state)),counts=Object.fromEntries(actions.map(a=>[a,0]));
    for(const {id,action} of decisions){
      const r=next.records[id];
      I.plan(next,id,{name:r.name,action,stage:"candidate",priority:r.priority,target:"",due:""},now);
      counts[action]++;
    }
    return {state:next,counts,count:decisions.length};
  }
  root.DesaboIdentityTriage=Object.freeze({actions,eligible,apply});
})(globalThis);
