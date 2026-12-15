import { dnrDomain } from '../core/hosts.js';

export const NETWORK_RULE_ID = 1;

/* fetch/XHR, sendBeacon/ping, WebSocket and WebTransport requests from an enabled
   website to another site ('thirdParty' = a different registrable domain) */
export const networkRules = prefs => {
  if (!prefs.enabled || !prefs.network || !prefs.hosts.length) {
    return [];
  }
  const policies = (prefs.policies && typeof prefs.policies === 'object' && !Array.isArray(prefs.policies))
    ? prefs.policies
    : {};
  if (Array.isArray(policies['*']) && policies['*'].includes('network')) {
    return [];
  }
  const excluded = Object.keys(policies)
    .filter(h => Array.isArray(policies[h]) && policies[h].includes('network'))
    .map(dnrDomain)
    .filter((h, i, l) => h && l.indexOf(h) === i);
  const condition = {
    domainType: 'thirdParty',
    resourceTypes: ['xmlhttprequest', 'ping', 'websocket', 'webtransport']
  };
  // initiatorDomains also covers subdomains, so '*.example.com' becomes 'example.com'
  if (!prefs.hosts.includes('*')) {
    const initiators = prefs.hosts.map(dnrDomain).filter((h, i, l) => h && l.indexOf(h) === i);
    if (!initiators.length) {
      return [];
    }
    condition.initiatorDomains = initiators;
  }
  if (excluded.length) {
    condition.excludedInitiatorDomains = excluded;
  }
  return [{
    id: NETWORK_RULE_ID,
    priority: 1,
    action: {type: 'block'},
    condition
  }];
};
