export const urlHost = url => {
  try {
    return new URL(url).hostname;
  }
  catch (e) {
    return '';
  }
};

/* wildcard-aware list membership: matches exact hosts, '*', and '*.' patterns
   the same way match patterns do ('*.example.com' covers example.com and
   any-depth subdomains like www.example.com, a.b.example.com) */
export const matchesHost = (hostname, entry) => {
  hostname = hostname.toLowerCase();
  entry = entry.toLowerCase();
  if (entry === '*') {
    return true;
  }
  if (entry === hostname) {
    return true;
  }
  if (entry.startsWith('*.')) {
    const domain = entry.slice(2);
    return hostname === domain || hostname.endsWith('.' + domain);
  }
  return false;
};

/* DNR initiatorDomains / excludedInitiatorDomains accept lowercase ASCII domain labels
   without wildcards or ports */
export const dnrDomain = h => {
  const bare = String(h).trim().toLowerCase().replace(/^\*\./, '');
  return /^[a-z0-9.-]+$/.test(bare) && !bare.startsWith('.') && !bare.endsWith('.') && !bare.includes('..')
    ? bare
    : '';
};
