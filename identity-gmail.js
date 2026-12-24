/* Strict Gmail read-only session for the identity inventory. No storage or revocation. */
(function(root){
  "use strict";
  const SCOPE="https://www.googleapis.com/auth/gmail.readonly";
  const BASE="https://gmail.googleapis.com/gmail/v1/users/me/";
  const QUERIES=Object.freeze([
    '{subject:"welcome to" subject:"account created" subject:"your new account" subject:"registration confirmation" subject:"bienvenue chez" subject:"bienvenue sur" subject:"compte créé" subject:"ברוכים הבאים" subject:"ברוך הבא"}',
    '{subject:"verify your email" subject:"confirm your email" subject:"verification code" subject:"confirm your account" subject:"code de vérification" subject:"confirmez votre adresse" subject:"אימות חשבון" subject:"קוד אימות"}',
    '{subject:"security alert" subject:"password reset" subject:"new login" subject:"new sign-in" subject:"alerte de sécurité" subject:"nouvelle connexion" subject:"התראת אבטחה" subject:"כניסה חדשה"}',
    '{subject:invoice subject:receipt subject:facture subject:reçu subject:חשבונית subject:קבלה}'
  ]);
  function create({identity, fetcher, oauth, now=Date.now}){
    let session=null, generation=0;
    const active=()=>!!session && now()<session.expires;
    const disconnect=()=>{generation++;session=null;};
    async function get(path,s){
      if(session!==s || !active())throw new Error("Session expired or changed");
      const response=await fetcher(BASE+path,{method:"GET",headers:{Authorization:"Bearer "+s.token},credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer"});
      if(session!==s || !active())throw new Error("Session expired or changed");
      if(!response.ok)throw new Error("Gmail HTTP "+response.status);
      const result=await response.json();
      if(session!==s || !active())throw new Error("Session expired or changed");
      return result;
    }
    async function login(clientId){
      disconnect();
      const attempt=generation;
      if(!/^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(String(clientId||"").trim()))throw new Error("Invalid OAuth client ID");
      const result=await new Promise((resolve,reject)=>{
        const client=oauth().initTokenClient({
          client_id:clientId.trim(),scope:SCOPE,include_granted_scopes:false,
          callback:resolve,error_callback:()=>reject(new Error("Google OAuth interrupted"))
        });
        client.requestAccessToken({prompt:"consent select_account"});
      });
      if(generation!==attempt)throw new Error("Session changed");
      const scopes=String(result?.scope||"").trim().split(/\s+/);
      const ttl=Number(result?.expires_in);
      if(result?.error || scopes.length!==1 || scopes[0]!==SCOPE || typeof result?.access_token!=="string" || !result.access_token || !Number.isFinite(ttl) || ttl<=0)
        throw new Error("OAuth denied: exact Gmail read-only permission required");
      const s={token:result.access_token,expires:now()+Math.min(ttl,3600)*1000,mailbox:""};
      session=s;
      try{
        const p=await get("profile?fields=emailAddress",s);
        s.mailbox=identity.normalizeMailbox(p.emailAddress);
        if(!s.mailbox)throw new Error("Invalid mailbox");
        return s.mailbox;
      }catch(e){if(session===s)disconnect();throw e;}
    }
    async function scanIdentity(onEvidence,progress=()=>{},limit=300){
      if(!active()||!session.mailbox)throw new Error("Connect Gmail read-only first");
      const s=session, mailbox=s.mailbox;
      const p=await get("profile?fields=emailAddress",s);
      if(identity.normalizeMailbox(p.emailAddress)!==mailbox){disconnect();throw new Error("Mailbox mismatch");}
      const ids=new Set();let partial=false,read=0,failed=0;
      const cap=Math.max(1,Math.min(300,Math.floor(Number(limit)||300)));
      for(let i=0;i<QUERIES.length;i++){
        let page="", count=0, pages=0;
        do{
          const path="messages?"+new URLSearchParams({maxResults:String(Math.min(100,cap-count)),q:QUERIES[i],fields:"messages(id),nextPageToken",...(page?{pageToken:page}:{})});
          const r=await get(path,s);
          const before=count;pages++;
          for(const m of r.messages||[]){if(count>=cap){partial=true;break;}if(typeof m.id==="string"&&/^[A-Za-z0-9_-]+$/.test(m.id)){ids.add(m.id);count++;}}
          page=typeof r.nextPageToken==="string"?r.nextPageToken:"";
          // Bound pagination even if a malformed response returns no IDs.
          if(page && (before===count || pages>=cap)){partial=true;break;}
        }while(page&&count<cap);
        if(page)partial=true;
        progress((i+1)/QUERIES.length*.25);
      }
      let attempted=0;
      for(const id of ids){
        if(session!==s || !active())throw new Error("Session expired or changed");
        let evidence=null;
        try{
          const m=await get("messages/"+encodeURIComponent(id)+"?format=metadata&metadataHeaders=From&metadataHeaders=Subject&fields=internalDate,payload(headers(name,value))",s);
          const headers=m.payload?.headers||[];
          const h=name=>headers.find(x=>String(x.name).toLowerCase()===name)?.value||"";
          const raw=String(h("from"));
          const from=identity.normalizeMailbox((raw.match(/<([^<>]+)>\s*$/)?.[1]||raw).trim());
          if(from)evidence={mailbox,from,subject:String(h("subject")),provider:"gmail",date:Number(m.internalDate)||0};
          read++;
        }catch(e){if(session!==s || !active())throw e;failed++;partial=true;}
        if(evidence)onEvidence(evidence);
        attempted++;progress(.25+.75*attempted/Math.max(1,ids.size));
      }
      progress(1);
      return {read,failed,partial};
    }
    return Object.freeze({login,disconnect,scanIdentity,get connected(){return active()&&!!session.mailbox},get account(){return active()?session.mailbox:""}});
  }
  const api={create,SCOPE,QUERIES};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  root.DesaboIdentityGmail=Object.freeze(api);
})(typeof globalThis!=="undefined"?globalThis:this);
