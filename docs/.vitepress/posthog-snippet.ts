// PostHog on docs.futuros.xyz — same US Cloud project as futuros.xyz.
// Hardcoded project key (public client key, same pattern as src/lib/analytics.ts
// and public/landing.html). Do NOT read VITE_POSTHOG_KEY: that env var is a
// stale key from a deleted project.
//
// Prod-gated to *.futuros.xyz so localhost / Vercel previews never emit.
// Persistence + cross-subdomain cookies match the product defaults so a
// docs → futuros.xyz hop in the same browser reuses distinct_id.

export const POSTHOG_PROJECT_KEY = "phc_YOUR_POSTHOG_PROJECT_KEY";
export const POSTHOG_API_HOST = "https://us.i.posthog.com";

export function isProductionHost(hostname: string): boolean {
  return hostname === "futuros.xyz" || hostname.endsWith(".futuros.xyz");
}

/** Opaque outreach token from `via`, `utm_id`, or `o`. Empty / missing → null. */
export function outreachTokenFromSearch(search: string): string | null {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const raw = q.get("via") || q.get("utm_id") || q.get("o");
  if (!raw) return null;
  const token = raw.trim().slice(0, 200);
  return token || null;
}

const OPAQUE = /^[A-Za-z0-9_-]{8,128}$/;

export function isOpaqueDocsToken(token: string): boolean {
  return OPAQUE.test(token);
}

type PostHogLite = {
  register_once: (props: Record<string, string>) => void;
  setPersonProperties?: (props: Record<string, string | boolean>) => void;
  identify?: (id: string) => void;
};

/** Super property + person property. First token wins (`register_once`). */
export function persistOutreachToken(ph: PostHogLite, search: string): string | null {
  const token = outreachTokenFromSearch(search);
  if (!token) return null;
  ph.register_once({ outreach_token: token });
  const person: Record<string, string | boolean> = { outreach_token: token };
  if (isOpaqueDocsToken(token)) {
    person.identify_reason = "client_session";
    person.has_client_session = true;
    ph.identify?.(token);
  }
  ph.setPersonProperties?.(person);
  return token;
}

/**
 * Official snippet loader (same shape as public/landing.html) + prod-gated init.
 * `capture_pageview: 'history_change'` covers VitePress client-side nav.
 * `custom_campaign_params` adds `via` / `utm_id` / `o` on top of stock UTM capture.
 */
export const POSTHOG_INLINE_SCRIPT = `(function(){var h=location.hostname;if(h!=="futuros.xyz"&&!(h.length>12&&h.slice(-12)===".futuros.xyz"))return;
!function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagPayload isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey getNextSurveyStep identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetPersonPropertiesForFlags setGroupPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getGroups get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loadToolbar get_property getSessionProperty createPersonProfile opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing clear_opt_in_out_capturing debug getPageViewId captureTraceFeedback captureTraceMetric".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
function persistOutreach(ph){ph=ph||window.posthog;if(!ph||!ph.register_once)return;try{var q=new URLSearchParams(location.search);var token=q.get("via")||q.get("utm_id")||q.get("o");if(!token){var m=document.cookie.match(/(?:^|;\\s*)futuros_o=([^;]+)/);if(m)try{token=decodeURIComponent(m[1])}catch(e){token=null}}if(!token)return;token=String(token).trim().slice(0,200);if(!token)return;ph.register_once({outreach_token:token});var person={outreach_token:token};if(/^[A-Za-z0-9_-]{8,128}$/.test(token)){person.identify_reason="client_session";person.has_client_session=true;if(ph.identify)ph.identify(token);}if(ph.setPersonProperties)ph.setPersonProperties(person);}catch(e){}}
if(window.posthog&&(window.posthog.__loaded||window.__futurosPosthogInit)){persistOutreach(window.posthog);return;}
window.__futurosPosthogInit=true;
posthog.init(${JSON.stringify(POSTHOG_PROJECT_KEY)},{api_host:${JSON.stringify(POSTHOG_API_HOST)},persistence:"localStorage+cookie",cross_subdomain_cookie:true,capture_pageview:"history_change",capture_pageleave:true,autocapture:true,capture_exceptions:true,capture_dead_clicks:true,capture_performance:true,person_profiles:"identified_only",custom_campaign_params:["via","utm_id","o"],enable_heatmaps:true,session_recording:{maskAllInputs:true,maskTextSelector:"[data-ph-mask]"},loaded:persistOutreach});
})();`;
