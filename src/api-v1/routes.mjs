// Minimal /v1 endpoints that prove the skeleton (docs/program/API.md §2.2).
// Route shape: {method, path: RegExp, auth, scope, write, query, exemptPaths, handler}.
// `auth:false` routes are public; `scope:null` means any authenticated principal.
import {validateContract} from '../contract-validate.mjs';
import {opportunityListRoutes} from './opportunity-list.mjs';
import {V1Error, V1_SCHEMA_VERSION} from './errors.mjs';
import {candidateRoutes, unavailableCandidateSource} from './candidates.mjs';
import {eventRoutes, unavailableEventSource} from './events.mjs';
import {aiUsageRoutes} from '../ai-usage-routes.mjs';
import {calendarFeedRoutes} from '../notify/ics-feeds.mjs';
import {preparationPlanRoutes} from '../prep-plan-routes.mjs';
import {preparationChecklistRoutes} from '../prep-checklist-routes.mjs';

const opportunityId = '([A-Za-z0-9][A-Za-z0-9._:@-]{0,159})'; // common#/$defs/id without '/'

/** Default source until the opportunity ledger (P1) is connected: nothing is published. */
export const emptyOpportunitySource = Object.freeze({get: () => null});

function positiveInteger(raw, field) {
  if (!/^[1-9][0-9]{0,15}$/u.test(raw) || !Number.isSafeInteger(Number(raw))) {
    throw new V1Error('invalid_field', field + ' must be a positive integer', {details: {field}});
  }
  return Number(raw);
}

export function defaultRoutes({authState, opportunities = emptyOpportunitySource, candidates = unavailableCandidateSource, events = unavailableEventSource, collectionEvents = null, aiUsage = null, calendar = {}}) {
  return [
    // X-2 ICS feed (src/notify/ics-feeds.mjs); `calendar.feeds` (IcsFeedStore) unset -> 503.
    ...calendarFeedRoutes(calendar),
    // P4-C AI usage ledger (src/ai-usage-routes.mjs); 503 until an AiUsageLedger is passed as `aiUsage`.
    ...aiUsageRoutes({ledger: aiUsage}),
    // P1-D2 candidate ledger (src/api-v1/candidates.mjs); 503 until a ledger source is configured.
    ...candidateRoutes({candidates}),
    // P0-11 event feed (src/api-v1/events.mjs); 503 until an event source (schema V15 database) is configured.
    ...eventRoutes({events, collectionEvents}),
    ...opportunityListRoutes(opportunities),
    ...preparationPlanRoutes(opportunities, opportunityId),
    ...preparationChecklistRoutes(opportunities, opportunityId),
    {
      method: 'GET', path: /^\/v1\/health$/u, auth: false,
      // No paths, versions or counts: only whether the API can serve.
      handler: () => ({status: 200, body: {
        schemaVersion: V1_SCHEMA_VERSION,
        status: authState() === 'ok' ? 'ok' : 'degraded',
        components: {auth: authState() === 'ok' ? 'ok' : authState() === 'unconfigured' ? 'disabled' : 'misconfigured'},
      }}),
    },
    {
      method: 'GET', path: /^\/v1\/principal$/u, scope: null,
      handler: ({principal}) => ({status: 200, body: {
        schemaVersion: V1_SCHEMA_VERSION,
        principal: {id: principal.id, kind: principal.kind, scopes: [...principal.scopes]},
      }}),
    },
    {
      method: 'GET', path: new RegExp('^/v1/opportunities/' + opportunityId + '$', 'u'), scope: 'opportunity:read',
      query: ['revision'],
      handler: ({params, query, headers}) => {
        const id = params[0];
        const revision = query.has('revision') ? positiveInteger(query.get('revision'), 'revision') : null;
        const item = opportunities.get(id, {revision});
        if (item === null || item === undefined) throw new V1Error('not_found', 'opportunity not found');
        // Producer-side contract check: an invalid record is never sent.
        if (!validateContract('opportunity', item) || item.opportunityId !== id || (revision !== null && item.revision !== revision)) {
          throw new V1Error('contract_violation', 'stored opportunity does not satisfy the v1 contract');
        }
        const etag = JSON.stringify(item.opportunityId + ':' + item.revision);
        if (headers['if-none-match'] === etag) return {status: 304, body: null, headers: {ETag: etag}};
        return {status: 200, body: item, headers: {ETag: etag}};
      },
    },
  ];
}
