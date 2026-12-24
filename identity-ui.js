/* Identity workspace. All destructive actions remain manual on the provider's official site. */
(function () {
  "use strict";
  const I = DesaboIdentity, C = DesaboIdentityImport, A = DesaboIdentityAssist, B = DesaboIdentityTriage;
  const readonlyGmail=DesaboIdentityGmail.create({identity:I,fetcher:(...a)=>fetch(...a),oauth:()=>google.accounts.oauth2});
  let state = I.load(localStorage), busy = false, notice = "", error = false, scanProgress = 0;
  let selected=new Set(), imported=null, importBaseline=null, batch=null, triage=null;
  const label = {
    action: {reviewClosure:["Examiner si inutilisé","בדוק אם לא בשימוש"],reviewBilling:["Vérifier l’abonnement","בדוק מנוי"],cancelSubscription:["Résilier un abonnement","לבטל מנוי"],review:["À examiner","לבדיקה"],keep:["Conserver","לשמור"],secure:["Sécuriser","לאבטח"],migrate:["Migrer","להעביר"],delete:["Fermer le compte","לסגור חשבון"],ignore:["Faux positif","לא רלוונטי"]},
    stage: {candidate:["Indice à confirmer","מועמד לבדיקה"],confirmed:["Compte confirmé","חשבון מאומת"],planned:["Action planifiée","פעולה מתוכננת"],requested:["Demande envoyée par moi","בקשה נשלחה על ידי"],complete:["Terminé (confirmé par moi)","הושלם (אישרתי)"],dismissed:["Écarté","הוסר מהרשימה"]},
    priority: {normal:["Normale","רגילה"],high:["Haute","גבוהה"],critical:["Critique","קריטית"]},
    evidence: {registration:["Inscription","הרשמה"],verification:["Vérification","אימות"],security:["Connexion / sécurité","כניסה / אבטחה"],billing:["Facturation (indice faible)","חיוב (ראיה חלשה)"],manual:["Ajout manuel","נוסף ידנית"]},
    providers: {gmail:["Gmail","Gmail"],outlook:["Outlook","Outlook"],manual:["Manuel","ידני"]},
    authMethod:{unknown:["Inconnue","לא ידועה"],password:["Mot de passe propre au service","סיסמה של השירות"],google:["Connexion Google","כניסת Google"],microsoft:["Connexion Microsoft","כניסת Microsoft"],apple:["Connexion Apple","כניסת Apple"],other:["Autre / SSO","אחר / SSO"]},
    mfa:{unknown:["À vérifier","לבדיקה"],enabled:["Activée","מופעל"],disabled:["Désactivée","כבוי"],na:["Non applicable","לא רלוונטי"]},
    access:{unknown:["Inconnu","לא ידוע"],review:["À vérifier","לבדיקה"],retained:["Accès conservé volontairement","נשמר בכוונה"],revoked:["Révocation confirmée par moi","ביטול אושר על ידי"],na:["Aucun / non applicable","אין / לא רלוונטי"]},
    recommendation:{secure:["Sécuriser en priorité","אבטח תחילה"],keep:["Conserver si confirmé","שמור אם אומת"],migrate:["Migration professionnelle à envisager","שקול העברה מקצועית"],billing:["Facturation / preuve insuffisante","חיוב / ראיה חלשה"],group:["Rapprocher / vérifier le signal","בדוק כפילות"],closure:["Fermeture à envisager si inutilisé","שקול סגירה אם לא בשימוש"],review:["À examiner","לבדיקה"]},
    checks:{recovery:["Récupération et méthode de connexion vérifiées","שחזור ושיטת כניסה נבדקו"],data:["Données nécessaires sauvegardées (si applicable)","נתונים חשובים גובו (אם רלוונטי)"],billing:["Abonnement et facturation vérifiés","מנוי וחיוב נבדקו"],permissions:["Autorisations tierces vérifiées","הרשאות צד שלישי נבדקו"],newLogin:["Nouvelle connexion testée avant de retirer l’ancienne","כניסה חדשה נבדקה לפני הסרת הישנה"]}
  };
  const L = (group, k) => T(...(label[group][k] || [k,k]));
  const choice = (group, selected, all=false) => (all ? '<option value="">'+esc(T("Tous","הכול"))+'</option>' : "") +
    Object.keys(label[group]).map(k=>'<option value="'+esc(k)+'"'+(k===selected?' selected':'')+'>'+esc(L(group,k))+'</option>').join("");
  function persist() {
    try { I.save(localStorage,state); return true; }
    catch { notice=T("Stockage local indisponible : les modifications ne sont pas enregistrées.","אין אחסון מקומי: השינויים לא נשמרו."); error=true; return false; }
  }
  function status() {
    const el=$("#identityStatus");
    el.textContent=notice; el.className=notice ? "banner "+(error?"b-warn":"b-info") : "hidden";
    const prog=$("#identityProgress"); prog.classList.toggle("hidden",!busy); prog.firstElementChild.style.width=Math.round(scanProgress*100)+"%";
    $("#identityScan").disabled=busy; $("#identityOutlookScan").disabled=busy; $("#identityGmailConnect").disabled=busy; $("#identityGmailDisconnect").disabled=busy;
    $("#identityImportFile").disabled=busy; $("#identityImportApply").disabled=busy||!imported||!C.preview(state,imported).matched; $("#identityImportCancel").disabled=busy;
    $("#identityGmailState").textContent=readonlyGmail.connected?T("Gmail lecture seule : ","Gmail לקריאה בלבד: ")+readonlyGmail.account:T("Gmail lecture seule non connecté.","Gmail לקריאה בלבד אינו מחובר."); $("#identityAdd").disabled=busy; $("#identityClear").disabled=busy;
  }
  const mailboxes = () => [...new Set(Object.values(state.records).map(r=>r.mailbox))].sort();
  function filters(){
    return {query:$("#identityQuery").value, mailbox:$("#identityMailbox").value, action:$("#identityAction").value, stage:$("#identityStage").value, priority:$("#identityPriority").value,recommendation:$("#identityRecommendation").value};
  }
  function visibleRecords(){
    const f=filters();
    return I.select(state,f).filter(r=>!f.recommendation||(f.recommendation==="none"?!r.recommendation:r.recommendation?.category===f.recommendation));
  }
  function selectionStatus(list=visibleRecords()){
    const allowed=new Set(list.filter(C.eligible).map(r=>r.id));
    selected=new Set([...selected].filter(id=>allowed.has(id)));
    $("#identitySelectionCount").textContent=selected.size+T(" sélectionnés / "," נבחרו / ")+allowed.size+T(" validables dans cette vue"," ניתנים לאישור בתצוגה");
    $("#identitySelectAll").disabled=busy||allowed.size===0;
    $("#identityUnselect").disabled=busy||selected.size===0;
    $("#identityBatchApply").disabled=busy||selected.size===0;
  }
  function rows(){
    const list=visibleRecords();
    selectionStatus(list);
    const groups=A.groups(list), pending=list.filter(I.pending).length;
    $("#identityNext").disabled=busy||!pending;
    $("#identityGroups").disabled=busy||!groups.length;
    $("#identityTriage").disabled=busy||!list.some(B.eligible);
    $("#identityAssistCount").textContent=pending+T(" dossiers ouverts · "," רשומות פתוחות · ")+groups.length+T(" groupes possibles dans la vue"," קבוצות אפשריות בתצוגה");
    $("#identityCount").textContent=T("Résultats : ","תוצאות: ")+list.length;
    $("#identityRows").innerHTML=list.length?list.map(r=>{
      const evidence=r.evidence.map(k=>'<span class="pill '+(k==="security"?"p-maybe":"p-news")+'">'+esc(L("evidence",k))+'</span>').join(" ");
      const priority=r.priority==="critical"?"p-cancel":r.priority==="high"?"p-maybe":"p-done";
      const due=r.due ? '<small class="'+(I.pending(r)&&r.due<=I.today()?"identity-overdue":"muted")+'">'+esc(r.due)+'</small>' : "";
      const rec=r.recommendation;
      const suggestion=rec?'<br><small class="identity-suggestion">'+esc(L("recommendation",rec.category))+' · '+esc(L("priority",rec.priority))+'</small>':"";
      const check=C.eligible(r)?'<input type="checkbox" data-identity-select="'+esc(r.id)+'" aria-label="'+esc(T("Sélectionner ","בחר ")+r.domain)+'" '+(selected.has(r.id)?"checked ":"")+(busy?"disabled":"")+'>':"";
      return '<tr><td>'+check+'</td><td class="sender"><b>' +esc(r.name)+'</b><small>'+esc(r.domain)+'</small><br><small>'+esc(r.mailbox)+'</small></td>'+
        '<td>'+evidence+'<br><small class="muted">'+esc(r.providers.map(k=>L("providers",k)).join(" · "))+' · '+esc(r.lastSeen?fmtDate(r.lastSeen):"—")+'</small></td>'+
        '<td><span class="pill '+priority+'">'+esc(L("priority",r.priority))+'</span>'+(r.authMethod&&r.authMethod!=="unknown"?'<br><small>'+esc(L("authMethod",r.authMethod))+'</small>':"")+(r.access&&r.access!=="unknown"?'<br><small>'+esc(L("access",r.access))+'</small>':"")+'</td>'+
        '<td><b>'+esc(L("action",r.action))+'</b><br><small>'+esc(L("stage",r.stage))+'</small>'+(r.target?'<br><small>'+esc(r.target)+'</small>':"")+'<br>'+due+suggestion+'</td>'+
        '<td><button type="button" data-identity-edit="'+esc(r.id)+'" '+(busy?"disabled":"")+'>'+esc(T("Gérer","ניהול"))+'</button></td></tr>';
    }).join(""):'<tr><td colspan="6" class="empty">'+esc(T("Aucun compte dans ce filtre. Lance une recherche ou ajoute un compte manuellement.","אין חשבונות בסינון זה. הפעל סריקה או הוסף חשבון ידנית."))+'</td></tr>';
  }
  window.renderIdentity=function(){
    let f=filters();
    $("#identityMailbox").innerHTML='<option value="">'+esc(T("Toutes les boîtes","כל התיבות"))+'</option>'+mailboxes().map(m=>'<option value="'+esc(m)+'">'+esc(m)+'</option>').join("");
    $("#identityMailbox").value=mailboxes().includes(f.mailbox)?f.mailbox:"";
    for(const [id, group, value] of [["identityAction","action",f.action],["identityStage","stage",f.stage],["identityPriority","priority",f.priority],["identityRecommendation","recommendation",f.recommendation]]) {
      const el=$("#"+id); el.innerHTML=choice(group,value,true); el.value=value||"";
    }
    const records=Object.values(state.records);
    $("#identityTotal").textContent=records.length;
    $("#identityReview").textContent=records.filter(r=>r.stage==="candidate").length;
    $("#identityPending").textContent=records.filter(r=>I.pending(r)&&["secure","migrate","reviewClosure","reviewBilling","cancelSubscription","delete"].includes(r.action)).length;
    $("#identityDone").textContent=records.filter(r=>r.stage==="complete").length;
    const due=I.dueRecords(state);
    $("#identityReminders").textContent=due.length?T("Actions arrivées à échéance : ","פעולות שהגיע זמנן: ")+due.length+" — "+due.slice(0,5).map(r=>r.name).join(", "):T("Aucune action arrivée à échéance.","אין פעולות שהגיע זמנן.");
    $("#identityReminders").className="banner "+(due.length?"b-warn":"b-info");
    $("#identityLast").textContent=state.lastScan?T("Dernière recherche : ","סריקה אחרונה: ")+fmtDate(state.lastScan.at)+" · "+state.lastScan.read+T(" messages examinés"," הודעות נבדקו")+(state.lastScan.partial?T(" · résultats partiels (limites ou erreurs)"," · תוצאות חלקיות"):""):T("Aucune recherche enregistrée.","טרם נשמרה סריקה.");
    status(); rows();
  };
  function modalTitle(title, content) { openModal('<h3>'+esc(title)+'</h3>'+content); }
  const field=(title,id,type,value,extra="")=>'<label class="f"><span>'+esc(title)+'</span><input type="'+type+'" id="'+id+'" value="'+esc(value||"")+'" '+extra+'></label>';
  const cancel=()=>'<button type="button" data-identity-modal="close">'+esc(T("Annuler","ביטול"))+'</button>';
  function addModal(){
    modalTitle(T("Ajouter un compte","הוסף חשבון"),'<form id="identityAddForm" class="identity-form">'+
      field(T("Nom du service","שם השירות"),"iaName","text","","maxlength=160")+
      field(T("Domaine (ex. example.com)","דומיין"),"iaDomain","text","","required maxlength=253")+
      field(T("Adresse utilisée pour ce compte","כתובת המשויכת לחשבון"),"iaMailbox","email","","required maxlength=254")+
      '<div id="identityFormError" class="muted" role="alert"></div><div class="row"><button class="primary" type="submit">'+esc(T("Ajouter","הוסף"))+'</button>'+cancel()+'</div></form>');
  }
  const triageOptions=()=>'<option value="">'+esc(T("Laisser sans décision","ללא החלטה"))+'</option>'+B.actions.map(a=>'<option value="'+esc(a)+'">'+esc(L("action",a))+'</option>').join("");
  function triageDecisions(){
    return $$("[data-triage-decision]").filter(el=>el.value).map(el=>({id:el.dataset.triageDecision,action:el.value}));
  }
  function triageSummary(){
    const form=$("#identityTriageForm");if(!form||!triage)return;
    const items=triageDecisions(),counts=Object.fromEntries(B.actions.map(a=>[a,items.filter(i=>i.action===a).length]));
    $("#identityTriageSummary").textContent=B.actions.map(a=>L("action",a)+" : "+counts[a]).join(" · ")+" · "+T("Sans décision : ","ללא החלטה: ")+(triage.ids.length-items.length);
    $("#identityTriageConfirm").checked=false;
    $("#identityTriageSave").disabled=true;
  }
  function openTriage(){
    if(busy)return;
    const baseline=snapshot();
    state=I.load(localStorage);
    if(snapshot()!==baseline){notice=importError(new Error("changed"));error=true;renderIdentity();return;}
    const all=visibleRecords(),list=all.filter(B.eligible);
    if(!list.length){notice=T("Aucun dossier sans décision dans cette vue.","אין רשומות ללא החלטה בתצוגה זו.");error=true;renderIdentity();return;}
    if(list.length>C.MAX_ROWS){notice=T("Réduis la vue à 2 000 dossiers maximum avant le tri.","צמצם את התצוגה ל-2,000 רשומות לכל היותר.");error=true;renderIdentity();return;}
    triage={baseline,ids:list.map(r=>r.id)};
    modalTitle(T("Tri groupé de la vue","מיון קבוצתי של התצוגה"),
      '<form id="identityTriageForm" class="identity-form">'+
      '<p>'+esc(T("Choisis une règle commune pour tous les dossiers, puis change uniquement les exceptions. Les dossiers déjà traités ou critiques sont exclus.","בחר כלל משותף לכל הרשומות, ואז שנה רק את החריגים. רשומות שטופלו או קריטיות אינן נכללות."))+'</p>'+
      '<div class="banner b-info">'+esc(T("Dossiers éligibles : ","רשומות מתאימות: ")+list.length+T(" · Dossiers protégés dans la vue : "," · רשומות מוגנות בתצוגה: ")+(all.length-list.length))+'</div>'+
      '<div class="row identity-triage-toolbar"><label class="f">'+esc(T("Règle commune (aucune sauvegarde immédiate)","כלל משותף (ללא שמירה מיידית)"))+'<select id="identityTriageRule">'+triageOptions()+'</select></label>'+
      '<button type="button" id="identityTriageSetAll">'+esc(T("Appliquer à toutes les lignes","החל על כל השורות"))+'</button></div>'+
      '<div class="identity-triage-list">'+list.map(r=>'<div class="identity-triage-item"><div><b>'+esc(r.name)+'</b><small class="muted">'+esc(r.domain+' · '+r.mailbox)+'</small>'+
      (r.recommendation?'<small class="muted">'+esc(L("recommendation",r.recommendation.category))+'</small>':"")+'</div>'+
      '<label class="f"><span class="small">'+esc(T("Décision locale","החלטה מקומית"))+'</span><select aria-label="'+esc(T("Décision pour ","החלטה עבור ")+r.domain+" · "+r.mailbox)+'" data-triage-decision="'+esc(r.id)+'">'+triageOptions()+'</select></label></div>').join("")+'</div>'+
      '<div id="identityTriageSummary" role="status" class="banner b-info"></div>'+
      '<label class="row"><input type="checkbox" id="identityTriageConfirm"><span>'+esc(T("Je confirme uniquement ces choix de tri local. Aucun compte n’est confirmé, fermé, ni aucun abonnement résilié.","אני מאשר מיון מקומי בלבד. לא מאומת או נסגר חשבון ולא מבוטל מנוי."))+'</span></label>'+
      '<div id="identityTriageError" role="alert" class="muted"></div><div class="row"><button type="submit" id="identityTriageSave" class="primary" disabled>'+esc(T("Enregistrer les décisions locales","שמור החלטות מקומיות"))+'</button>'+cancel()+'</div></form>');
    triageSummary();
  }
  $("#identityTriage").onclick=openTriage;
  document.addEventListener("click",e=>{
    if(e.target.id!=="identityTriageSetAll"||busy||!triage||!$("#identityTriageRule"))return;
    const value=$("#identityTriageRule").value;
    if(value&&!B.actions.includes(value))return;
    for(const sel of $$("[data-triage-decision]"))sel.value=value;
    triageSummary();
  });
  document.addEventListener("change",e=>{
    if(e.target.matches("[data-triage-decision]"))triageSummary();
    else if(e.target.id==="identityTriageConfirm")$("#identityTriageSave").disabled=!e.target.checked||!triageDecisions().length;
    else if(e.target.id==="identityTriageRule"){$("#identityTriageConfirm").checked=false;$("#identityTriageSave").disabled=true;}
  });
  document.addEventListener("submit",e=>{
    if(e.target.id!=="identityTriageForm")return;
    e.preventDefault();if(busy||!triage||!$("#identityTriageConfirm").checked)return;
    try{
      if(snapshot()!==triage.baseline||JSON.stringify(visibleRecords().filter(B.eligible).map(r=>r.id))!==JSON.stringify(triage.ids))throw new Error("changed");
      const result=B.apply(I.load(localStorage),triage.ids,triageDecisions());
      safeCommit(result.state,triage.baseline);triage=null;selected.clear();
      notice=result.count+T(" décisions de tri enregistrées localement. Aucun compte modifié."," החלטות מיון נשמרו מקומית. לא שונה חשבון.");error=false;
      closeModal();renderIdentity();
    }catch(err){
      $("#identityTriageError").textContent=err.message==="changed"?T("Inventaire ou filtre modifié : ferme cette fenêtre et recommence le tri.","הרשימה או הסינון השתנו: סגור ופתח את המיון מחדש."):T("Choix invalide, dossier protégé ou stockage indisponible. Aucune décision enregistrée.","בחירה לא תקינה, רשומה מוגנת או אחסון לא זמין. לא נשמרו החלטות.");
      $("#identityTriageConfirm").checked=false;$("#identityTriageSave").disabled=true;
    }
  });
  function groupModal(){
    const groups=A.groups(visibleRecords());
    modalTitle(T("Groupes possibles de services","קבוצות שירות אפשריות"),
      '<p class="muted">'+esc(T("Même service et même boîte présumés : vérifie chaque dossier. Aucun compte ni décision ne sera fusionné.","אותו שירות ותיבה משוערים: בדוק כל רשומה. אין מיזוג חשבונות או החלטות."))+'</p>'+
      groups.map(g=>'<div class="identity-assist-panel"><b>'+esc(g.service)+'</b><p class="small muted">'+esc(g.mailbox)+'</p>'+
      g.records.map(r=>'<div class="row identity-group-item"><span>'+esc(r.domain)+' · '+esc(L("action",r.action))+'</span><button type="button" data-identity-group-edit="'+esc(r.id)+'">'+esc(T("Gérer","ניהול"))+'</button></div>').join("")+'</div>').join("")+
      '<div class="row">'+cancel()+'</div>');
  }
  $("#identityNext").onclick=()=>{if(!busy){const r=A.next(visibleRecords());if(r)editModal(r.id);}};
  $("#identityGroups").onclick=()=>{if(!busy)groupModal();};
  function guidePanel(r, action){
    const service=A.find(r.domain), links=A.links(r.domain,action);
    const labelFor={account:T("Ouvrir le portail officiel","פתח אתר רשמי"),guide:T("Guide officiel","מדריך רשמי"),support:T("Assistance officielle","תמיכה רשמית"),billing:T("Vérifier les abonnements","בדוק מנויים"),cancellation:T("Guide de résiliation","מדריך ביטול מנוי")};
    const common=T("Confirme d’abord que ce compte existe et que la bonne boîte est utilisée.","ודא תחילה שהחשבון קיים ושהתיבה נכונה.");
    const steps={
      migrate:[common,T("Vérifie l’accès à la nouvelle adresse, la récupération et le mode de connexion (Google, SSO ou mot de passe).","בדוק גישה לכתובת החדשה, שחזור ושיטת כניסה."),T("Depuis le service officiel, vérifie si un changement d’adresse est possible. Préserve l’ancien accès jusqu’au test de la nouvelle connexion.","בדוק באתר הרשמי אם ניתן לשנות כתובת. שמור על הגישה הישנה עד בדיקת הכניסה החדשה.")],
      secure:[common,T("Vérifie les méthodes de récupération, le MFA et les sessions actives. Garde un accès de secours.","בדוק שיטות שחזור, אימות דו-שלבי וחיבורים פעילים. שמור דרך גיבוי."),T("Passe en revue les autorisations et les dépendances ; ne révoque rien à l’aveugle.","בדוק הרשאות ותלויות; אל תבטל דבר ללא בדיקה.")],
      reviewClosure:[common,T("Vérifie si le service est encore utilisé et s’il existe un abonnement, des fichiers ou des dépendances. Ne ferme aucun compte à ce stade.","בדוק אם השירות בשימוש ואם קיים מנוי, נתונים או תלויות. אל תסגור חשבון בשלב זה.")],
      reviewBilling:[common,T("Vérifie si un abonnement est actif, son renouvellement et les ressources concernées. Aucune résiliation à ce stade.","בדוק אם מנוי פעיל, את החידוש והמשאבים המושפעים. אין ביטול בשלב זה.")],
      cancelSubscription:[common,T("Vérifie le forfait actif, le renouvellement et les ressources affectées. Ne lance aucune suppression de compte.","בדוק מנוי פעיל, חידוש ומשאבים מושפעים. אל תמחק חשבון."),T("Si tu décides de résilier, utilise le service officiel et vérifie la confirmation avant de marquer l’action terminée.","אם החלטת לבטל, פעל באתר הרשמי ובדוק אישור לפני סימון כהושלם.")],
      delete:[common,T("Vérifie les données, la facturation et les dépendances. Ne ferme pas un compte nécessaire à un projet.","בדוק נתונים, חיובים ותלויות. אל תסגור חשבון הנחוץ לפרויקט.")],
      keep:[common,T("Vérifie l’accès et confirme que tu souhaites garder ce compte.","בדוק גישה ואשר שברצונך לשמור על החשבון.")],
      review:[common,T("Vérifie si le service est utilisé, si un abonnement existe et si des ressources dépendent du compte.","בדוק שימוש, מנוי ותלויות.")]
    };
    return '<h3>'+esc(T("Parcours assisté","טיפול מודרך"))+'</h3>'+
      '<p class="small muted">'+esc(service?T("Service probable : ","שירות משוער: ")+service.name:T("Service non répertorié : aucun lien généré à partir de l’expéditeur. Utilise un favori ou un site officiel connu.","שירות לא מוכר: לא נוצר קישור מהשולח. השתמש בסימנייה או באתר רשמי מוכר."))+'</p>'+
      (service?.context==="integration"?'<p class="small">'+esc(T("Un e-mail peut indiquer une intégration de formulaire plutôt qu’un compte de connexion ; vérifie les sites et formulaires avant toute modification.","הדוא״ל עשוי להעיד על שילוב טופס ולא על חשבון כניסה; בדוק אתרים וטפסים לפני שינוי."))+'</p>':service?.context==="billingIntermediary"?'<p class="small">'+esc(T("Une facture peut provenir d’un marchand utilisant ce prestataire de paiement ; identifie d’abord le véritable service.","חשבונית עשויה להגיע מסוחר המשתמש בשירות התשלומים; זהה תחילה את השירות האמיתי."))+'</p>':"")+
      (service?.sensitive?'<div class="banner b-warn">'+esc(T("Service potentiellement critique : vérifie les projets, clés, accès administrateurs et moyens de récupération avant tout changement.","שירות שעשוי להיות קריטי: בדוק פרויקטים, מפתחות, הרשאות ושחזור לפני שינוי."))+'</div>':'')+
      '<ol>'+ (steps[action]||steps.review).map(s=>'<li>'+esc(s)+'</li>').join("")+'</ol>'+
      '<div class="row identity-guide-links">'+links.map(l=>'<a class="btn" href="'+esc(l.url)+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">'+esc(labelFor[l.kind])+'</a>').join("")+'</div>'+
      '<details><summary>'+esc(T("Vérifier ou résilier un abonnement (sans fermer le compte)","בדוק או בטל מנוי בלי לסגור חשבון"))+'</summary><p>'+esc(T("Une facture est un indice, pas la preuve d’un abonnement actif. Vérifie le renouvellement, le forfait, les ressources et les effets d’une résiliation. Une résiliation n’est pas une suppression de compte.","חשבונית אינה הוכחה למנוי פעיל. בדוק חידוש, מסלול, משאבים והשלכות ביטול. ביטול מנוי אינו מחיקת חשבון."))+'</p><button type="button" data-identity-modal="billing-draft">'+esc(T("Copier une demande de renseignements","העתק בקשת מידע"))+'</button></details>';
  }
  let editBaseline=null;
  function editModal(id){
    editBaseline=snapshot();state=I.load(localStorage);
    const r=state.records[id]; if(!r)return;
    modalTitle(T("Gérer ce compte","ניהול חשבון"),'<p class="muted">'+esc(r.domain+" · "+r.mailbox)+'</p><form id="identityPlanForm" data-record="'+esc(id)+'" class="identity-form">'+
      field(T("Nom du service","שם השירות"),"ipName","text",r.name,"maxlength=160")+
      '<div class="identity-form-grid"><label class="f">'+esc(T("Action","פעולה"))+'<select id="ipAction">'+choice("action",r.action)+'</select></label><label class="f">'+esc(T("État","מצב"))+'<select id="ipStage">'+choice("stage",r.stage)+'</select></label>'+
      '<label class="f">'+esc(T("Priorité","עדיפות"))+'<select id="ipPriority">'+choice("priority",r.priority)+'</select></label>'+
      field(T("Échéance (facultative)","מועד (אופציונלי)"),"ipDue","date",r.due)+
      '</div>'+field(T("Nouvelle adresse (migration seulement)","כתובת חדשה (העברה בלבד)"),"ipTarget","email",r.target)+'<section class="identity-assist-panel" id="ipGuide">'+guidePanel(r,r.action)+'</section>'+
      '<h3>'+esc(T("Connexion et contrôle de sécurité","כניסה ואבטחה"))+'</h3><div class="identity-form-grid">'+
      '<label class="f">'+esc(T("Méthode de connexion","שיטת כניסה"))+'<select id="ipAuthMethod">'+choice("authMethod",r.authMethod||"unknown")+'</select></label>'+
      '<label class="f">'+esc(T("Double authentification","אימות דו-שלבי"))+'<select id="ipMfa">'+choice("mfa",r.mfa||"unknown")+'</select></label>'+
      '<label class="f">'+esc(T("Autorisations tierces","הרשאות צד שלישי"))+'<select id="ipAccess">'+choice("access",r.access||"unknown")+'</select></label></div>'+
      '<div class="identity-checks">'+I.checks.map(k=>'<label class="row"><input type="checkbox" data-id-check="'+esc(k)+'"'+((r.checks||[]).includes(k)?" checked":"")+'><span>'+esc(L("checks",k))+'</span></label>').join("")+'</div>'+
      '<div class="banner b-warn">'+esc(T("La fermeture, la migration et la révocation d'accès se font manuellement dans le service officiel. Avant toute fermeture, vérifie données, facturation, récupération et dépendances. Un changement de mail ne révoque pas forcément les connexions existantes.","סגירה, העברה וביטול הרשאות ידניים באתר הרשמי. לפני סגירה בדוק נתונים, תשלומים, שחזור ותלויות. שינוי כתובת אינו מבטל בהכרח חיבורים קיימים."))+'</div>'+
      '<label class="row"><input type="checkbox" id="ipVerified"><span>'+esc(T("J’ai confirmé l’action dans le service (obligatoire pour « Terminé » ou « Demande envoyée »).","אישרתי את הפעולה בשירות (נדרש להשלמה או בקשה שנשלחה)."))+'</span></label>'+
      '<div id="identityFormError" class="muted" role="alert"></div><div class="row"><button class="primary" type="submit">'+esc(T("Enregistrer","שמור"))+'</button><button type="submit" id="ipSaveNext">'+esc(T("Enregistrer et suivant","שמור והבא"))+'</button><button type="button" data-identity-modal="draft">'+esc(T("Copier un modèle de demande","העתק נוסח בקשה"))+'</button>'+cancel()+'</div></form>');
  }
  function draft(r, action, target) {
    const fr=action==="migrate" ? "Bonjour, je souhaite modifier l’adresse de connexion de mon compte "+r.name+" de "+r.mailbox+" vers "+target+". Merci de m’indiquer la procédure sécurisée, sans demander mon mot de passe." :
      "Bonjour, je souhaite connaître la procédure de fermeture de mon compte "+r.name+" associé à "+r.mailbox+". Merci de confirmer les conséquences sur mes données et éventuels abonnements avant toute suppression.";
    const he=action==="migrate" ? "שלום, ברצוני לעדכן את כתובת החשבון "+r.name+" מ-"+r.mailbox+" ל-"+target+". אנא שלחו את ההליך המאובטח, ללא בקשת הסיסמה שלי." :
      "שלום, ברצוני לברר את הליך סגירת החשבון "+r.name+" המשויך ל-"+r.mailbox+". נא לאשר את ההשלכות על הנתונים והמנויים לפני המחיקה.";
    return T(fr,he);
  }
  const formError=msg=>{$("#identityFormError").textContent=msg;};
  document.addEventListener("submit",e=>{
    const f=e.target;
    if(!["identityAddForm","identityPlanForm"].includes(f.id))return;
    e.preventDefault(); if(busy)return;
    try{
      if(f.id==="identityAddForm") I.addManual(state,{name:$("#iaName").value,domain:$("#iaDomain").value,mailbox:$("#iaMailbox").value});
      else {
        if(snapshot()!==editBaseline)throw new Error("changed");
        const nextState=I.load(localStorage);
        const following=e.submitter?.id==="ipSaveNext"?A.next(visibleRecords(),f.dataset.record):null;
        const stage=$("#ipStage").value, confirmed=$("#ipVerified").checked;
        if(stage==="requested"&&!confirmed)throw new Error("confirmation");
        I.plan(nextState,f.dataset.record,{name:$("#ipName").value,action:$("#ipAction").value,stage,priority:$("#ipPriority").value,target:$("#ipTarget").value,due:$("#ipDue").value,confirmed,authMethod:$("#ipAuthMethod").value,mfa:$("#ipMfa").value,access:$("#ipAccess").value,checks:$$("[data-id-check]:checked").map(el=>el.dataset.idCheck)});
        safeCommit(nextState,editBaseline);
        notice=T("Inventaire enregistré localement.","הרשימה נשמרה מקומית.");error=false;
        closeModal();renderIdentity();
        if(following && visibleRecords().some(r=>r.id===following.id&&I.pending(r)))editModal(following.id);
        return;
      }
      if(persist()){notice=T("Inventaire enregistré localement.","הרשימה נשמרה מקומית.");error=false;}
      closeModal();renderIdentity();
    }catch(err){
      const msg=err.message==="billing"?T("Vérifie l’abonnement et la facturation avant de marquer la résiliation terminée.","בדוק את המנוי והחיוב לפני סימון הביטול כהושלם."):err.message==="changed"?T("Inventaire modifié dans un autre onglet. Ferme cette fenêtre et recharge la page.","הרשימה השתנתה בלשונית אחרת. סגור ורענן את הדף."):err.name==="QuotaExceededError"||err.name==="SecurityError"?T("Stockage local indisponible : rien n’a été enregistré.","האחסון המקומי אינו זמין: לא נשמר דבר."):err.message==="target"?T("Indique une nouvelle adresse différente de l’adresse actuelle.","הזן כתובת חדשה שונה מהכתובת הנוכחית."):err.message==="confirmation"?T("Confirme que tu as effectué l’action avant de la marquer terminée ou envoyée.","אשר שביצעת את הפעולה לפני סימון כהושלמה או נשלחה."):T("Vérifie le domaine, l’adresse et la cohérence de l’action avec son état.","בדוק את הדומיין, הכתובת וההתאמה בין הפעולה למצב.");
      formError(msg);
    }
  });
  function showBillingDraft(button,message){
    if(!button.isConnected)return;
    let text=button.parentElement.querySelector("textarea");
    if(!text){text=document.createElement("textarea");text.readOnly=true;text.rows=5;text.setAttribute("aria-label",T("Modèle à copier","נוסח להעתקה"));button.parentElement.append(text);}
    text.value=message;text.focus();text.select();
  }
  document.addEventListener("click",e=>{
    const groupEdit=e.target.closest("[data-identity-group-edit]");
    if(groupEdit&&!busy){editModal(groupEdit.dataset.identityGroupEdit);return;}
    const b=e.target.closest("[data-identity-modal]"); if(!b)return;
    if(b.dataset.identityModal==="billing-draft"){
      const form=$("#identityPlanForm"), r=form&&state.records[form.dataset.record];if(!r)return;
      const message=T("Bonjour, pouvez-vous confirmer si mon compte "+r.name+" est associé à un abonnement actif, sa date de renouvellement et les conséquences d’une résiliation sans suppression du compte ? Ceci est une demande d’information uniquement, sans autorisation de modifier ou résilier mon abonnement.","שלום, האם לחשבון "+r.name+" יש מנוי פעיל, מה מועד החידוש ומה השלכות ביטול המנוי ללא מחיקת החשבון? זו בקשת מידע בלבד, ללא אישור שינוי או ביטול.");
      if(navigator.clipboard?.writeText)navigator.clipboard.writeText(message).then(()=>toast(T("Copié","הועתק"))).catch(()=>showBillingDraft(b,message));
      else showBillingDraft(b,message);
      return;
    }
    if(b.dataset.identityModal==="close"){batch=null;triage=null;closeModal();return;}
    if(b.dataset.identityModal==="clear"){if(busy)return;resetImport();selected.clear();batch=null;triage=null;state=I.fresh();persist();closeModal();renderIdentity();return;}
    if(b.dataset.identityModal==="draft"){
      const form=$("#identityPlanForm"),r=form&&state.records[form.dataset.record];if(!r)return;
      const a=$("#ipAction").value,t=I.normalizeMailbox($("#ipTarget").value);
      if(a==="cancelSubscription"){$("#ipGuide details").open=true;$("#ipGuide [data-identity-modal=billing-draft]").click();return;}
      if(!["migrate","delete"].includes(a)){formError(T("Choisis une migration, une résiliation ou une fermeture pour préparer une demande.","בחר העברה, ביטול מנוי או סגירה להכנת בקשה."));return;}
      if(a==="migrate"&&(!t||t===r.mailbox)){formError(T("Indique une adresse de migration valide et différente.","הזן כתובת חדשה תקינה ושונה."));return;}
      copy(draft(r,a,t));
    }
  });
  document.addEventListener("change",e=>{
    if(e.target.id!=="ipAction")return;
    const form=$("#identityPlanForm"),r=form&&state.records[form.dataset.record];
    if(r)$("#ipGuide").innerHTML=guidePanel(r,e.target.value);
  });
  $("#identityRows").addEventListener("click",e=>{const b=e.target.closest("[data-identity-edit]");if(b&&!busy)editModal(b.dataset.identityEdit);});
  $("#identityQuery").addEventListener("input",rows);
  for(const id of ["identityMailbox","identityAction","identityStage","identityPriority","identityRecommendation"])$("#"+id).addEventListener("change",rows);
  const snapshot=()=>localStorage.getItem(I.STORAGE_KEY);
  function safeCommit(next,baseline){
    if(snapshot()!==baseline)throw new Error("changed");
    I.save(localStorage,next);
    state=next;
  }
  function resetImport(){
    imported=null;importBaseline=null;$("#identityImportFile").value="";
    $("#identityImportPreview").innerHTML="";$("#identityImportPreview").classList.add("hidden");
    $("#identityImportControls").classList.add("hidden");
  }
  function importError(err){
    return err.message==="duplicate"?T("Doublon exact dans le CSV : une même boîte et un même domaine apparaissent deux fois.","כפילות מדויקת בקובץ: אותה תיבה ואותו דומיין פעמיים."):
      err.message==="changed"?T("Inventaire modifié depuis la prévisualisation. Recharge le CSV ou resélectionne les dossiers.","הרשימה השתנתה. טען שוב את הקובץ או בחר רשומות מחדש."):
      err.message==="target"?T("Indique une adresse de destination valide et différente de chaque boîte à migrer.","הזן כתובת יעד תקינה ושונה מכל כתובת להעברה."):
      err.message==="protected"?T("Une décision a changé. Resélectionne les dossiers éligibles.","החלטה השתנתה. בחר שוב רשומות מתאימות."):
      T("CSV non valide, trop volumineux ou recommandation non autorisée. Aucun changement enregistré.","קובץ לא תקין, גדול מדי או המלצה לא מורשית. לא נשמרו שינויים.");
  }
  function importPreview(){
    const p=C.preview(state,imported);
    const lines=Object.entries(p.byCategory).map(([k,n])=>'<li>'+esc(L("recommendation",k))+": "+n+'</li>').join("");
    const info=$("#identityImportPreview");
    info.innerHTML='<p><b>'+p.total+" "+esc(T("lignes CSV","שורות CSV"))+'</b> · '+p.matched+" "+esc(T("recommandations importables","המלצות לייבוא"))+' · '+p.protected+" "+esc(T("décisions protégées","החלטות מוגנות"))+' · '+p.existing+" "+esc(T("déjà importées","כבר יובאו"))+' · '+p.missing+" "+esc(T("dossiers absents de cette boîte/inventaire","רשומות שאינן ברשימה"))+'</p>'+
      (lines?'<ul class="identity-import-counts">'+lines+'</ul>':"")+
      '<p class="muted small">'+p.groups+" "+esc(T("groupes de services potentiellement identiques, sans fusion automatique. Les lignes de classification non correspondantes ne sont pas ajoutées.","קבוצות שירות אפשריות, ללא מיזוג אוטומטי. שורות לא תואמות אינן מתווספות."))+'</p>';
    info.classList.remove("hidden");
    $("#identityImportControls").classList.remove("hidden");
    $("#identityImportApply").disabled=busy||!p.matched;
  }
  $("#identityImportFile").addEventListener("change",async e=>{
    if(busy)return;
    const file=e.target.files?.[0];
    imported=null;importBaseline=null;
    $("#identityImportPreview").classList.add("hidden");$("#identityImportControls").classList.add("hidden");
    if(!file)return;
    busy=true;status();rows();
    try{
      if(file.size>C.LIMIT)throw new Error("size");
      const entries=C.parse(await file.text());
      importBaseline=snapshot();state=I.load(localStorage);selected.clear();
      imported=entries;notice="";error=false;
    }catch(err){resetImport();notice=importError(err);error=true;}
    finally{busy=false;renderIdentity();if(imported)importPreview();}
  });
  $("#identityImportCancel").onclick=()=>{if(!busy)resetImport();};
  $("#identityImportApply").onclick=()=>{
    if(busy||!imported)return;
    try{
      if(snapshot()!==importBaseline)throw new Error("changed");
      const result=C.applyImport(I.load(localStorage),imported);
      if(!result.summary.matched)throw new Error("protected");
      safeCommit(result.state,importBaseline);
      notice=result.summary.matched+" "+T("recommandations importées localement. Aucune action sur les comptes.","המלצות יובאו מקומית. ללא פעולה בחשבונות.");error=false;resetImport();
    }catch(err){notice=importError(err);error=true;resetImport();}
    renderIdentity();
  };
  $("#identityRows").addEventListener("change",e=>{
    const el=e.target.closest("[data-identity-select]");if(!el||busy)return;
    const id=el.dataset.identitySelect;if(el.checked&&C.eligible(state.records[id]))selected.add(id);else selected.delete(id);
    selectionStatus();
  });
  $("#identitySelectAll").onclick=()=>{if(!busy){selected=new Set(visibleRecords().filter(C.eligible).map(r=>r.id));rows();}};
  $("#identityUnselect").onclick=()=>{selected.clear();rows();};
  $("#identityBatchApply").onclick=()=>{
    if(busy||!selected.size)return;
    const current=I.load(localStorage);
    const ids=[...selected],records=ids.map(id=>current.records[id]);
    if(records.some(r=>!C.eligible(r))){state=current;selected.clear();notice=importError(new Error("protected"));error=true;renderIdentity();return;}
    const counts={keep:0,secure:0,migrate:0};records.forEach(r=>counts[r.recommendation.action]++);
    batch={ids,baseline:snapshot()};
    modalTitle(T("Valider les recommandations sélectionnées","אישור המלצות נבחרות"),'<form id="identityBatchForm" class="identity-form"><p>'+esc(T("Les actions seront enregistrées localement. Les comptes restent à confirmer, aucune action externe et aucune fermeture automatique.","הפעולות יישמרו מקומית. החשבונות עדיין דורשים אימות וללא פעולה חיצונית או סגירה אוטומטית."))+'</p><ul>'+Object.entries(counts).filter(([,n])=>n).map(([k,n])=>'<li>'+esc(L("action",k))+": "+n+'</li>').join("")+'</ul>'+
      (counts.migrate?field(T("Adresse de destination pour les migrations sélectionnées","כתובת יעד להעברות נבחרות"),"identityBatchTarget","email","","required maxlength=254"):"")+
      '<label class="row"><input type="checkbox" id="identityBatchConfirm" required><span>'+esc(T("Je valide ces recommandations comme plan local, sans confirmer l’existence des comptes.","אני מאשר את ההמלצות כתוכנית מקומית בלבד, לא כאימות החשבונות."))+'</span></label><div id="identityBatchError" role="alert" class="muted"></div><div class="row"><button type="submit" class="primary">'+esc(T("Enregistrer le plan local","שמור תוכנית מקומית"))+'</button>'+cancel()+'</div></form>');
  };
  document.addEventListener("submit",e=>{
    if(e.target.id!=="identityBatchForm")return;
    e.preventDefault();if(busy||!batch||!$("#identityBatchConfirm").checked)return;
    try{
      if(snapshot()!==batch.baseline)throw new Error("changed");
      const result=C.applyBatch(I.load(localStorage),batch.ids,$("#identityBatchTarget")?.value||"");
      safeCommit(result.state,batch.baseline);
      selected.clear();batch=null;notice=result.count+" "+T("recommandations validées dans le plan local.","המלצות אושרו בתוכנית המקומית.");error=false;closeModal();renderIdentity();
    }catch(err){$("#identityBatchError").textContent=importError(err);}
  });
  $("#identityAdd").onclick=addModal;
  $("#identityGmailConnect").onclick=async()=>{
    if(busy)return;
    busy=true;error=false;notice=T("Connexion Gmail lecture seule…","חיבור Gmail לקריאה בלבד…");status();
    try{await readonlyGmail.login($("#identityGmailClient").value);notice=T("Gmail connecté avec autorisation de lecture seule.","Gmail מחובר לקריאה בלבד.");}
    catch{notice=T("Connexion refusée ou interrompue. Vérifie le Client ID et autorise uniquement la lecture.","החיבור נדחה או הופסק. בדוק את מזהה הלקוח והרשאת הקריאה.");error=true;}
    finally{busy=false;status();}
  };
  $("#identityGmailDisconnect").onclick=()=>{readonlyGmail.disconnect();notice=T("Session Gmail locale fermée.","הפעלת Gmail המקומית נסגרה.");error=false;status();};
  $("#identityScan").onclick=()=>scanProviders(readonlyGmail.connected?[["Gmail",readonlyGmail]]:[]);
  $("#identityOutlookScan").onclick=()=>scanProviders(O.connected?[["Outlook",O]]:[]);
  async function scanProviders(providers){
    if(busy)return;
    if(!providers.length){notice=T("Connecte d'abord la boîte correspondante.","חבר תחילה את התיבה המתאימה.");error=true;status();return;}
    busy=true;error=false;scanProgress=0;status();rows();
    let read=0,failed=0,partial=false;
    const before=Object.keys(state.records).length;
    try{
      for(let i=0;i<providers.length;i++){
        const [name,P]=providers[i];notice=T("Recherche des indices de comptes dans ","חיפוש חשבונות ב-")+name+"…";status();
        try{
          const r=await P.scanIdentity(e=>I.putEvidence(state,e),p=>{scanProgress=(i+p)/providers.length;status();});
          read+=r.read;failed+=r.failed;partial=partial||r.partial;
        }catch{failed++;partial=true;}
      }
      state.lastScan={at:Date.now(),read,failed,partial};
      const added=Object.keys(state.records).length-before;
      notice=added+T(" nouveaux candidats · "," מועמדים חדשים · ")+read+T(" messages examinés. "," הודעות נבדקו. ")+(partial?T("Recherche partielle : limites ou erreurs ; réessaie si besoin.","סריקה חלקית: מגבלות או שגיאות."):"");
      error=partial;persist();
    }finally{busy=false;renderIdentity();}
  };
  function download(data,name,type){
    const a=document.createElement("a"),url=URL.createObjectURL(new Blob([data],{type}));
    a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  $("#identityExport").onclick=()=>download(I.csv(visibleRecords()),"desabo-identite.csv","text/csv;charset=utf-8");
  $("#identityCalendar").onclick=()=>{
    const records=visibleRecords().filter(r=>I.pending(r)&&r.due);
    if(!records.length){notice=T("Aucune échéance à exporter dans cette vue.","אין מועדים לייצוא בתצוגה זו.");error=true;status();return;}
    download(I.reminders(records),"desabo-rappels.ics","text/calendar;charset=utf-8");
  };
  $("#identityClear").onclick=()=>modalTitle(T("Effacer l’inventaire local ?","למחוק את הרשימה המקומית?"),'<p>'+esc(T("Cela efface la liste et les plans dans CE navigateur, pas tes comptes sur Internet.","הרשימה והתכניות יימחקו בדפדפן זה בלבד, לא החשבונות באינטרנט."))+'</p><div class="row"><button class="danger" data-identity-modal="clear">'+esc(T("Effacer","מחק"))+'</button>'+cancel()+'</div>');
  window.resetIdentityLocal=()=>{
    if(busy){toast(T("Attends la fin de la recherche d’identité.","המתן לסיום סריקת הזהות."));return false;}
    resetImport();selected.clear();batch=null;triage=null;state=I.fresh();notice="";error=false;persist();return true;
  };
  setInterval(()=>{if(!busy&&location.hash==="#identite")renderIdentity();},60000);
})();
