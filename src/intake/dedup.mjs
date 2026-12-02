const GPT_RESEARCH_PRODUCER = 'iseol.collector.gpt-research';

function noticeIdentity(rawUrl, normalizedTitle) {
  const url = URL.parse(rawUrl);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password
    || (url.pathname === '/' && !url.search && !url.hash)) return null;

  // Keep the path, query and fragment. Publishers can use any of them to identify a posting.
  const canonicalUrl = url.href;
  return { key: JSON.stringify([canonicalUrl, normalizedTitle]), canonicalUrl, normalizedTitle };
}

/** Build review suggestions from latest candidate rows without merging or editing any evidence. */
export function groupDuplicateCandidates(candidates) {
  const observed = new Set();
  const identities = candidates.map(({ producer, listingId, title, sourceUrl, organizerUrlHint }) => {
    // Preserve the whole title, including any year and edition the collector supplied.
    const normalizedTitle = title.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
    const source = normalizedTitle ? noticeIdentity(sourceUrl, normalizedTitle) : null;
    const hint = normalizedTitle && organizerUrlHint ? noticeIdentity(organizerUrlHint, normalizedTitle) : null;
    if (source && producer !== GPT_RESEARCH_PRODUCER) observed.add(source.key);
    return { member: { producer, listingId }, source, hint };
  });

  const groups = new Map();
  function add({ key, canonicalUrl, normalizedTitle }, member) {
    if (!groups.has(key)) groups.set(key, { canonicalUrl, normalizedTitle, members: [] });
    groups.get(key).members.push(member);
  }

  for (const { member, source, hint } of identities) {
    if (source) add(source, member);
    // Portal hints can be general organizer pages. Require a direct observation of the
    // same URL and title before using a hint, and never chain one hint through another.
    if (hint && hint.key !== source?.key && observed.has(hint.key)) add(hint, member);
  }
  return [...groups.values()].filter(group => group.members.length > 1);
}
