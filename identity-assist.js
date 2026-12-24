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
    {name:"Make",domains:["make.com"],migration:"https://help.make.com/change-your-email-address",sensitive:true},
    {name:"WordPress.com",domains:["wordpress.com"],migration:"https://wordpress.com/support/email-address/",sensitive:true},
    {name:"Upwork",domains:["upwork.com"],migration:"https://support.upwork.com/hc/en-us/articles/211067528-How-to-edit-your-freelancer-account-information"},
    {name:"Freelancer",domains:["freelancer.com","notifications.freelancer.com"],guide:"https://www.freelancer.com/support/freelancer/profile/completing-editing-account-details"},
    {name:"RapidAPI",domains:["rapidapi.com"],guide:"https://docs.rapidapi.com/v2.0/docs/account-creation-and-settings",sensitive:true},
    {name:"MapTiler",domains:["cloud.maptiler.com","maptiler.com"],migration:"https://docs.maptiler.com/guides/maps-apis/maps-platform/how-to-change-name-and-email-in-maptiler-cloud-account-administration/",sensitive:true},
    {name:"MailerSend",domains:["mailersend.com"],support:"https://www.mailersend.com/contact-us",sensitive:true},
    {name:"Web3Forms",domains:["web3forms.com"],guide:"https://docs.web3forms.com/getting-started/faq",sensitive:true,context:"integration"},
    {name:"Tavily",domains:["tavily.com"],guide:"https://docs.tavily.com/documentation/platform/managing-organizations",sensitive:true},
    {name:"Kamatera",domains:["kamatera.com"],billing:"https://www.kamatera.com/faq/answer/can-i-change-the-information-on-my-invoice/",sensitive:true},
    {name:"Twelve Data",domains:["twelvedata.com","outgoing.twelvedata.com"],billing:"https://twelvedata.com/refunds",sensitive:true},
    {name:"AirLabs",domains:["airlabs.co"],account:"https://airlabs.co/",sensitive:true},
    {name:"Origami",domains:["origami.ms"],support:"https://origami.ms/contact-us/",sensitive:true},
    {name:"CVwizard",domains:["cvwizard.com"],support:"https://www.cvwizard.com/en/contact"},
    {name:"VisualCV",domains:["visualcv.com"],cancellation:"https://www.visualcv.com/cancellation-and-refund-policy/"},
    {name:"Code with Mosh",domains:["codewithmosh.com"],support:"https://codewithmosh.com/p/contact"},
    {name:"Kickresume",domains:["kickresume.com"],support:"https://www.kickresume.com/en/contact/"},
    {name:"Programming Hub",domains:["programminghub.io"],support:"https://programminghub.io/support"},
    {name:"Resume.io",domains:["resume.io"],guide:"https://help.resume.io/en/articles/3785600",billing:"https://help.resume.io/en/articles/3888960"},
    {name:"Docker",domains:["docker.com","notify.docker.com"],guide:"https://docs.docker.com/accounts/individual/manage-account/",sensitive:true},
    {name:"Supabase",domains:["supabase.com","mail.app.supabase.io"],account:"https://supabase.com/dashboard/account/me",guide:"https://supabase.com/changelog/34794-dashboard-updates-240225-070425",sensitive:true},
    {name:"Railway",domains:["railway.app","notify.railway.app"],guide:"https://docs.railway.com/access/accounts",sensitive:true},
    {name:"Resend",domains:["resend.com"],guide:"https://resend.com/docs/dashboard/settings/profile",sensitive:true},
    {name:"ngrok",domains:["ngrok.com"],support:"https://ngrok.com/support",sensitive:true},
    {name:"AnyDesk",domains:["anydesk.com"],guide:"https://support.anydesk.com/how-do-i-change-my-contact-details",sensitive:true},
    {name:"Fortinet",domains:["fortinet.com"],guide:"https://community.fortinet.com/customer-service-42/customer-service-tip-how-to-change-the-master-account-id-email-address-used-for-product-registration-95886",sensitive:true},
    {name:"Spaceship",domains:["spaceship.com"],guide:"https://www.spaceship.com/security/",sensitive:true},
    {name:"Stripe",domains:["stripe.com"],guide:"https://support.stripe.com/questions/change-the-email-address-associated-with-a-stripe-account",sensitive:true,context:"billingIntermediary"},
    {name:"Suno",domains:["suno.com"],cancellation:"https://help.suno.com/en/articles/2410369"},
    {name:"WhatsApp",domains:["support.whatsapp.com","whatsapp.com"],guide:"https://faq.whatsapp.com/1082491466048496/",sensitive:true},
    {name:"Twilio",domains:["twilio.com","team.twilio.com"],guide:"https://help.twilio.com/articles/223135787-How-can-I-change-my-email-address-",billing:"https://help.twilio.com/articles/55716594723611-How-do-I-view-my-active-subscriptions",cancellation:"https://help.twilio.com/articles/55716568121371-How-do-I-cancel-a-subscription",sensitive:true}
  ];
  for(const s of directory){Object.freeze(s.domains);Object.freeze(s);}
  Object.freeze(directory);
  const find = domain => directory.find(s=>s.domains.includes(String(domain??"").trim().toLowerCase())) || null;
  function links(domain, action) {
    const s=find(domain); if(!s)return [];
    return [["account",s.account],["guide",action==="migrate"&&s.migration?s.migration:s.guide||s.migration],["support",s.support],["billing",s.billing],["cancellation",s.cancellation]].filter(([,url])=>url).map(([kind,url])=>({kind,url}));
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
