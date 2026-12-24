/* Classified CSV recommendations. No network access; no account changes. */
(function(root){
  "use strict";
  const I=root.DesaboIdentity;
  const LIMIT=2*1024*1024, MAX_ROWS=2000, MAX_CELL=4096;
  const categories=Object.freeze({
    secure:{source:"Sécuriser en priorité",action:"secure"},
    keep:{source:"Conserver si confirmé",action:"keep"},
    migrate:{source:"Migration professionnelle à envisager",action:"migrate"},
    billing:{source:"Facturation / preuve insuffisante",action:"review"},
    group:{source:"Rapprocher / vérifier le signal",action:"review"},
    closure:{source:"Fermeture à envisager si inutilisé",action:"review"},
    review:{source:"À examiner",action:"review"}
  });
  const priorities=["normal","high","critical"];
  const priorityRank={normal:0,high:1,critical:2};
  const categoryOf=s=>Object.keys(categories).find(k=>categories[k].source===s);
  const validRec=r=>r && Object.hasOwn(categories,r.category) && categories[r.category].action===r.action && priorities.includes(r.priority);
  const untouched=r=>!!r && r.stage==="candidate" && r.action==="review" && !r.updatedAt && !r.completedAt && !r.target && !r.due &&
    (r.authMethod||"unknown")==="unknown" && (r.mfa||"unknown")==="unknown" && (r.access||"unknown")==="unknown" && !(r.checks||[]).length;
  const eligible=r=>untouched(r)&&validRec(r.recommendation)&&r.recommendation.action!=="review";
  // Strict bounded RFC-4180-style parsing: BOM, quoted commas, escaped quotes and newlines.
  function parseCSV(input){
    if(typeof input!=="string"||input.length>LIMIT)throw new Error("size");
    const s=input.replace(/^\uFEFF/,"");
    let table=[],row=[],cell="",quoted=false,closed=false,started=false;
    const append=c=>{if(cell.length>=MAX_CELL)throw new Error("cell");cell+=c;};
    const put=()=>{if(row.length>=64)throw new Error("columns");row.push(cell);cell="";closed=false;started=false;};
    const end=()=>{put();if(row.some(v=>v!==""))table.push(row);row=[];if(table.length>MAX_ROWS+1)throw new Error("rows");};
    for(let n=0;n<s.length;n++){
      const c=s[n];
      if(c==="\0")throw new Error("invalid");
      if(quoted){
        if(c==='"'){
          if(s[n+1]==='"'){append('"');n++;}
          else{quoted=false;closed=true;}
        }else append(c);
        continue;
      }
      if(closed&&c!==","&&c!=="\n"&&c!=="\r")throw new Error("csv");
      if(c==='"'){if(started||cell.length||closed)throw new Error("csv");quoted=true;started=true;}
      else if(c===","){put();}
      else if(c==="\r"||c==="\n"){if(c==="\r"&&s[n+1]==="\n")n++;end();}
      else{started=true;append(c);}
    }
    if(quoted)throw new Error("csv");
    if(row.length||cell.length||started||closed)end();
    return table;
  }
  function parse(input){
    const rows=parseCSV(input);
    if(rows.length<2)throw new Error("empty");
    const header=rows.shift().map(v=>v.trim().toLowerCase());
    if(new Set(header).size!==header.length)throw new Error("header");
    const required=["domain","mailbox","categorie_proposee","action_proposee","priorite_proposee"];
    if(required.some(k=>!header.includes(k)))throw new Error("header");
    const idx=Object.fromEntries(required.map(k=>[k,header.indexOf(k)])), groupIdx=header.indexOf("service_probable");
    const seen=new Set(), result=[];
    for(const row of rows){
      if(row.length!==header.length)throw new Error("columns");
      const rawMail=row[idx.mailbox].trim().toLowerCase(),rawDomain=row[idx.domain].trim().toLowerCase();
      const mailbox=I.normalizeMailbox(rawMail),domain=I.normalizeDomain(rawDomain);
      if(!mailbox||!domain||mailbox!==rawMail||domain!==rawDomain||/[\x00-\x1f\x7f|]/.test(rawMail))throw new Error("identity");
      const id=mailbox+"|"+domain;
      if(seen.has(id))throw new Error("duplicate");
      seen.add(id);
      const category=categoryOf(row[idx.categorie_proposee].trim());
      const rec={category,action:row[idx.action_proposee].trim(),priority:row[idx.priorite_proposee].trim()};
      if(!validRec(rec))throw new Error("recommendation");
      // Only group counts use the optional untrusted label in RAM. Never persist free text.
      const group=groupIdx<0?"":row[groupIdx].trim().slice(0,160).normalize("NFKC").toLowerCase();
      result.push({id,mailbox,domain,rec,group});
    }
    return result;
  }
  function preview(state,entries){
    const out={total:entries.length,matched:0,protected:0,existing:0,missing:0,groups:0,byCategory:{},ready:[]};
    const groups=new Map();
    for(const item of entries){
      const r=Object.hasOwn(state.records,item.id)?state.records[item.id]:null;
      if(!r){out.missing++;continue;}
      if(!untouched(r)){out.protected++;continue;}
      if(r.recommendation){out.existing++;continue;}
      if(!validRec(item.rec))throw new Error("recommendation");
      out.matched++;out.byCategory[item.rec.category]=(out.byCategory[item.rec.category]||0)+1;
      if(item.group){const groupKey=item.mailbox+"|"+item.group;groups.set(groupKey,(groups.get(groupKey)||0)+1);}
      out.ready.push(item);
    }
    out.groups=[...groups.values()].filter(n=>n>1).length;
    return out;
  }
  function applyImport(state,entries){
    const summary=preview(state,entries);
    const next=JSON.parse(JSON.stringify(state));
    for(const item of summary.ready)next.records[item.id].recommendation={...item.rec};
    return {state:next,summary};
  }
  function applyBatch(state,ids,target=""){
    if(!Array.isArray(ids)||!ids.length||ids.length>MAX_ROWS||new Set(ids).size!==ids.length)throw new Error("selection");
    const list=ids.map(id=>Object.hasOwn(state.records,id)?state.records[id]:null);
    if(list.some(r=>!eligible(r)))throw new Error("protected");
    const migration=list.some(r=>r.recommendation.action==="migrate");
    const dest=I.normalizeMailbox(target);
    if(migration&&(!dest||dest!==String(target).trim().toLowerCase()||/[\x00-\x1f\x7f|]/.test(dest)||list.some(r=>r.recommendation.action==="migrate"&&r.mailbox===dest)))throw new Error("target");
    const next=JSON.parse(JSON.stringify(state));
    for(const r of list){
      const rec=r.recommendation;
      const priority=priorityRank[rec.priority]>priorityRank[r.priority]?rec.priority:r.priority;
      // Accept a recommendation as a local plan, not as confirmation the account exists.
      I.plan(next,r.id,{name:r.name,action:rec.action,stage:"candidate",priority,target:rec.action==="migrate"?dest:"",due:""});
    }
    return {state:next,count:list.length};
  }
  root.DesaboIdentityImport=Object.freeze({LIMIT,MAX_ROWS,categories,parse,preview,applyImport,untouched,eligible,applyBatch});
})(globalThis);
