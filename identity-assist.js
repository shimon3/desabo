/* Local assistance only. Exact, reviewed directory; never navigate to a sender-supplied URL. */
(function(root) {
  "use strict";
  const directory = [
    {name:"Google",domains:["google.com","accounts.google.com"],account:"https://myaccount.google.com/security",guide:"https://support.google.com/accounts/answer/46526",sensitive:true},
    {name:"Microsoft",domains:["microsoft.com","accountprotection.microsoft.com"],account:"https://account.microsoft.com/security",guide:"https://support.microsoft.com/en-us/accounts-billing/manage/change-the-email-address-or-phone-number-for-your-microsoft-account",sensitive:true},
    {name:"GitHub",domains:["github.com"],guide:"https://docs.github.com/en/authentication/securing-your-account-with-two-factor-authentication-2fa/configuring-two-factor-authentication",migration:"https://docs.github.com/en/account-and-profile/how-tos/email-preferences/changing-your-primary-email-address",sensitive:true},
    {name:"Cloudflare",domains:["cloudflare.com","notify.cloudflare.com","em1.cloudflare.com"],guide:"https://developers.cloudflare.com/fundamentals/user-profiles/change-password-or-email/",sensitive:true},
    {name:"Bitwarden",domains:["bitwarden.com"],guide:"https://bitwarden.com/help/setup-two-step-login/",sensitive:true},
    {name:"Proton",domains:["proton.me","recovery.proton.me"],account:"https://account.proton.me/",guide:"https://proton.me/support/set-account-recovery-methods",sensitive:true},
    {name:"Vercel",domains:["vercel.com"],guide:"https://vercel.com/docs/accounts",sensitive:true},
    {name:"SendPulse",domains:["sendpulse.com"],account:"https://fast.sendpulse.com/login/",guide:"https://sendpulse.com/knowledge-base/account-settings",billing:"https://sendpulse.com/knowledge-base/account-settings/billing/service-subscriptions",cancellation:"https://sendpulse.com/knowledge-base/account-settings/billing/subscription-tariff"},
    {name:"Zoho",domains:["zohoaccounts.com","zoho.com"],migration:"https://help.zoho.com/portal/en/kb/common-faqs/articles/how-do-i-change-the-email-address-of-my-account"},
    {name:"Fiverr",domains:["fiverr.com","e.fiverr.com"],guide:"https://help.fiverr.com/hc/en-us/articles/360011329498-Managing-your-account-settings"},
    {name:"TryHackMe",domains:["tryhackme.com"],guide:"https://help.tryhackme.com/en/articles/17697563-i-can-t-log-in-to-my-account"},
    {name:"n8n",domains:["n8n.io","info.n8n.io","mail.n8n.cloud","n8n.cloud"],account:"https://app.n8n.cloud/",guide:"https://support.n8n.io/article/how-to-access-the-n8n-cloud-console",sensitive:true},
    {name:"Twilio",domains:["twilio.com","team.twilio.com"],billing:"https://help.twilio.com/articles/55716594723611-How-do-I-view-my-active-subscriptions",cancellation:"https://help.twilio.com/articles/55716568121371-How-do-I-cancel-a-subscription",sensitive:true}
  ];
  for(const s of directory){Object.freeze(s.domains);Object.freeze(s);}
  Object.freeze(directory);
  const find = domain => directory.find(s=>s.domains.includes(String(domain??"").trim().toLowerCase())) || null;
  function links(domain, action) {
    const s=find(domain); if(!s)return [];
    return [["account",s.account],["guide",action==="migrate"&&s.migration?s.migration:s.guide||s.migration],["billing",s.billing],["cancellation",s.cancellation]].filter(([,url])=>url).map(([kind,url])=>({kind,url}));
  }
  function groups(records) {
    const map=new Map();
    for(const r of records) {
      const s=find(r.domain); if(!s)continue;
      const key=JSON.stringify([r.mailbox,s.name]);
      if(!map.has(key))map.set(key,{service:s.name,mailbox:r.mailbox,records:[]});
      map.get(key).records.push(r);
    }
    return [...map.values()].filter(g=>new Set(g.records.map(r=>r.domain)).size>1);
  }
  function next(records, afterId) {
    const open=r=>r&& !["complete","dismissed"].includes(r.stage);
    if(!afterId)return records.find(open)||null;
    const i=records.findIndex(r=>r.id===afterId);
    return records.slice(i+1).find(r=>r.id!==afterId&&open(r))||null;
  }
  root.DesaboIdentityAssist=Object.freeze({directory,find,links,groups,next});
})(globalThis);
