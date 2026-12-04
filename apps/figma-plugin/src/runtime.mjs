import {createPluginController} from './core.mjs';

const codes = new Set(['invalid_brief_text','brief_import_too_large','invalid_brief_json','invalid_brief_envelope',
  'invalid_judging_criteria','invalid_judging_criterion','scoring_revision_required','invalid_source_revision',
  'invalid_deadline','invalid_activity_binding','private_file_key_unavailable','file_binding_mismatch',
  'version_save_in_progress','configure_before_recording','version_api_unavailable','invalid_local_clock',
  'version_save_failed_or_unknown_check_figma_before_retry','version_result_unavailable_check_figma_before_retry',
  'file_changed_after_save_no_receipt_check_figma']);
function exact(value, keys) { return value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === [...keys].sort().join(','); }
export function startPlugin(api, html) {
  const controller = createPluginController(api);
  let lastRequestId = 0;
  api.showUI(html, {width: 440, height: 640});
  const post = message => api.ui.postMessage(message);
  api.ui.onmessage = async message => {
    const requestId = Number.isSafeInteger(message?.requestId) && message.requestId > 0 ? message.requestId : null;
    if (requestId === null) {post({type:'error',requestId,code:'unsupported_message'});return;}
    if (requestId <= lastRequestId) {post({type:'error',requestId,code:'duplicate_request_check_last_receipt'});return;}
    lastRequestId = requestId;
    try {
      switch (message.type) {
        case 'configure':
          if (!exact(message, ['type','requestId','raw','binding'])) throw Error('unsupported_message');
          post({type:'configured',requestId,...controller.configure(message.raw, message.binding)});break;
        case 'save':
          if (!exact(message, ['type','requestId','confirmed']) || message.confirmed !== true) {
            post({type:'error',requestId,code:'explicit_confirmation_required'});return;
          }
          post({type:'receipt',requestId,receipt:await controller.save()});break;
        case 'recover':
          if (!exact(message, ['type','requestId'])) throw Error('unsupported_message');
          post({type:'receipt',requestId,receipt:controller.recover()});break;
        default: throw Error('unsupported_message');
      }
    } catch (error) {
      post({type:'error',requestId,code:codes.has(error?.message)?error.message:'unsupported_message'});
    }
  };
  post({type:'ready'});
  return controller;
}
