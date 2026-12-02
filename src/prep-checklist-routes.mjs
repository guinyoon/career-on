import {V1Error} from './api-v1/errors.mjs';
import {validateContract} from './contract-validate.mjs';
import {buildPreparationChecklist} from './prep-checklist.mjs';

export function preparationChecklistRoutes(opportunities, opportunityIdPattern) {
  return [{
    method: 'GET',
    path: new RegExp('^/v1/opportunities/' + opportunityIdPattern + '/preparation-checklist$', 'u'),
    scope: 'opportunity:read',
    handler: ({params: [id]}) => {
      const item = opportunities.get(id, {revision: null});
      if (!item) throw new V1Error('not_found', 'opportunity not found');
      if (!validateContract('opportunity', item) || item.opportunityId !== id) {
        throw new V1Error('contract_violation', 'stored opportunity does not satisfy the v1 contract');
      }
      if (item.state === 'tombstone') throw new V1Error('not_found', 'opportunity not found');
      return {status: 200, body: buildPreparationChecklist(item), headers: {'Cache-Control': 'no-store'}};
    },
  }];
}
