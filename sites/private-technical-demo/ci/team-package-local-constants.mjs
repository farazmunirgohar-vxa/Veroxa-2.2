// TEST ONLY. These fictional actors and the named media policy are never production auth.
export const LOCAL_ORIGIN='http://127.0.0.1:8795';
export const LOCAL_OWNER='veroxa-package-local-owner-20261018';
export const LOCAL_TEAM='veroxa-package-local-team-20261018';
export const LOCAL_OTHER='veroxa-package-local-wrong-reader-20261018';
export const LOCAL_TENANT='synthetic.restaurant';
export const LOCAL_IMAGE='png8-alpha';
export const UPLOAD_OPERATION='package.local.upload.20261018';
export const PREVIEW_OPERATION='package.local.preview.20261018';
export const PROOF_LIMITS=Object.freeze({first:18,after_restart:4,total_requests:22,starts:2,compilations:1,migrations:1,request_ms:10000,command_ms:30000,phase_ms:120000,runtime_ms:480000,teardown_ms:30000,reserve_ms:60000,response_bytes:524288});
export const ROUTES=Object.freeze({
 '/owner/page':{actor:LOCAL_OWNER,path:'/onboarding',methods:['GET']},
 '/owner/request':{actor:LOCAL_OWNER,path:'/api/owner-setup',methods:['GET','POST']},
 '/owner/upload':{actor:LOCAL_OWNER,path:'/api/upload',methods:['POST']},
 '/owner/preview':{actor:LOCAL_OWNER,path:'/api/preview',methods:['POST']},
 '/owner/comparison':{actor:LOCAL_OWNER,path:'/api/media-comparison',methods:['GET']},
 '/owner/original':{actor:LOCAL_OWNER,path:'/api/media-original',methods:['GET']},
 '/owner/image-preview':{actor:LOCAL_OWNER,path:'/api/media-preview',methods:['GET']},
 '/owner/attachment':{actor:LOCAL_OWNER,path:'/api/owner-media-attachment',methods:['GET','POST']},
 '/team/package':{actor:LOCAL_TEAM,path:'/api/team-owner-package',methods:['GET','POST']},
 '/team/page':{actor:LOCAL_TEAM,path:'/team/package',methods:['GET']},
 '/wrong/package':{actor:LOCAL_OTHER,path:'/api/team-owner-package',methods:['GET']},
 '/owner/team-package':{actor:LOCAL_OWNER,path:'/api/team-owner-package',methods:['GET']},
});
export const DOMAIN_TABLES=Object.freeze(['owner_setup_requests','owner_setup_versions','owner_setup_operations','owner_media_attachments',
 'demo_sessions','demo_records','demo_image_permissions','demo_image_assessments','demo_image_previews','demo_image_audit','demo_preview_operations','demo_decisions','demo_decision_operations','demo_guards']);
