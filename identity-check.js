(function(){
  "use strict";
  const I=DesaboIdentity,G=DesaboIdentityGmail.create({identity:I,fetcher:(...args)=>fetch(...args),oauth:()=>google.accounts.oauth2});
  const $=id=>document.getElementById(id);
  let busy=false;
  function render(){ $("connect").disabled=busy;$("scan").disabled=busy||!G.connected;$("disconnect").disabled=busy||!G.connected; }
  $("connect").onclick=async()=>{busy=true;render();$("result").textContent="";$("progress").value=0;
    try{await G.login($("client").value);$("status").textContent="Gmail connecté en lecture seule. Vérifie la boîte sélectionnée dans Google avant la recherche.";}
    catch{$("status").textContent="Connexion refusée : Client ID, consentement ou permission non conforme.";}
    finally{busy=false;render();}
  };
  $("scan").onclick=async()=>{busy=true;render();$("result").textContent="";$("status").textContent="Recherche en cours…";
    const state=I.fresh();
    try{
      const result=await G.scanIdentity(e=>I.putEvidence(state,e),p=>{$("progress").value=p;},30);
      $("result").textContent=[result.read+" messages examinés",Object.keys(state.records).length+" domaines candidats",result.failed+" erreurs",result.partial?"Recherche partielle (limite / erreurs)":"Échantillon terminé"].join(" · ");
      $("status").textContent="Test terminé. Aucun message ni compte modifié.";
    }catch{$("status").textContent="Test interrompu. Reconnecte Gmail en lecture seule.";}
    finally{busy=false;render();}
  };
  $("disconnect").onclick=()=>{G.disconnect();$("status").textContent="Session locale fermée.";$("result").textContent="";$("progress").value=0;render();};
  window.addEventListener("pagehide",()=>G.disconnect());
  render();
})();
