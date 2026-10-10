import {spawnSync} from 'node:child_process';
import {fixture} from './image-assessment-fixture.mjs';
import {createImageAssessmentService} from '../../product-os/processing/image-assessment.mjs';
import {createImagePreviewService} from '../../product-os/processing/image-preview.mjs';
import {sha256} from '../../product-os/intake/schema.mjs';
import {grantDigest, RIGHTS_EVIDENCE_SCHEMA, RIGHTS_LEDGER_SCHEMA, GRANTOR_AUTHORITY_SCHEMA} from '../../product-os/rights/schema.mjs';

// Only programmatically generated pixels. No customer media or legal clearance.
export function syntheticImage({width = 960, height = 640, mode = 'RGBA', format = 'PNG', orientation = 1, metadata = true, transparency = false} = {}) {
  const child = spawnSync('python3', ['-I', '-c', `
from PIL import Image,ImageDraw,PngImagePlugin
import io,sys
mode=${JSON.stringify(mode)};fmt=${JSON.stringify(format)}
im=Image.new('RGBA',(${width},${height}),(12,30,60,0));d=ImageDraw.Draw(im)
d.rectangle((0,0,${width}//2,${height}//2),fill=(239,60,70,255))
d.rectangle((${width}//2,${height}//2,${width}-1,${height}-1),fill=(35,160,245,128))
d.polygon([(20,${height}-20),(20,${height}//2),(min(140,${width}-1),${height}-20)],fill=(255,200,20,255))
d.text((20,20),'SYNTHETIC TOP LEFT',fill=(255,255,255,255))
im=im.convert(mode);kw={}
if ${metadata ? 'True' : 'False'}:
 ex=Image.Exif();ex[274]=${orientation};ex[315]='synthetic-private-metadata';kw['exif']=ex;kw['icc_profile']=b'synthetic-profile-not-color-managed'
 if fmt=='PNG':
  info=PngImagePlugin.PngInfo();info.add_text('Comment','synthetic-private-text');kw['pnginfo']=info
if ${transparency ? 'True' : 'False'}:kw['transparency']=(0,0,0) if mode=='RGB' else 0
b=io.BytesIO();im.save(b,format=fmt,**kw);sys.stdout.buffer.write(b.getvalue())
`], {maxBuffer: 5000000, timeout: 10000});
  if (child.status !== 0 || child.error) throw Error(`synthetic image generation failed: ${child.stderr}`);
  return child.stdout;
}
export function previewFixture(t, options = {}) {
  const f = fixture(t, {bytes: options.bytes ?? syntheticImage(), mediaType: options.mediaType ?? 'image/png',
    ...(options.directory ? {directory: options.directory} : {})});
  const prepared = f.prepare(), {h, request, receipt} = prepared;
  const assessmentService = createImageAssessmentService({filename: f.filename, originalRoot: f.root,
    intakeStore: h.db, intakeService: h.service}); t.after(() => assessmentService.close());
  const assessment = assessmentService.assess(request).record;
  const {now, ...access} = request;
  const input = {...access, object_id: receipt.object_records[0].object_id,
    assessment_id: assessment.assessment_id, assessment_result_sha256: assessment.result_sha256};
  const control = {now, status: 'active', modifications: ['crop_resize'], grantorStatus: 'active',
    validTo: now + 100, revision: 1, crossTenant: false, purpose: 'internal_review', scope: 'allow'};
  const asset = sha256(`${input.tenant_id}/data/${input.object_id}`), principal = sha256('synthetic-preview-grantor');
  const rights = {
    tenantScopeDeriver: {deriveScope({identityEvidence, target}) {
      if (identityEvidence !== 'synthetic-login' || target.tenant_id !== input.tenant_id
        || target.object_id !== input.object_id || control.scope !== 'allow') throw Error('synthetic scope denied');
      return {schema_version: 'product.tenant/scope/v1', decision: 'allow', tenant_id: input.tenant_id,
        target: {tenant_id: input.tenant_id, family: 'data', action: 'read', object_ref_sha256: asset},
        principal_kind: 'human', principal_ref_sha256: input.actor.ref_sha256,
        identity_evidence_digest: sha256('synthetic-login'), context_version: 1};}},
    resolveRightsLedger() {
      const grant = {schema_version: RIGHTS_EVIDENCE_SCHEMA, rights_id: 'synthetic.preview.grant',
        tenant_id: control.crossTenant ? 'tenant.foreign' : input.tenant_id, asset_ref_sha256: asset,
        subject_ref_sha256: asset, subject_kind: 'asset', evidence_digest: sha256('synthetic-grant-only'),
        source_ref_sha256: sha256('synthetic-source-only'), grantor_kind: 'restaurant_owner',
        grantor_principal_sha256: principal, grantor_identity_digest: sha256('synthetic-grantor'),
        grantor_authority_version: 1, provenance_kind: 'owner_created', authority_basis: 'creator_or_owner',
        purposes: [control.purpose], platforms: ['internal'], audiences: ['internal'], territories: ['worldwide'],
        paid_context: 'organic_only', modifications: control.modifications, attribution_text: null,
        restrictions: ['no_endorsement','no_resale','no_sensitive_inference','no_sublicense'],
        valid_from: now - 1, valid_to: control.validTo, recorded_at: now - 2,
        status: control.status, supersedes_rights_id: null};
      return {schema_version: RIGHTS_LEDGER_SCHEMA, tenant_id: input.tenant_id, asset_ref_sha256: asset,
        revision: control.revision, grants: [{...grant, digest: grantDigest(grant)}]};},
    resolveGrantorAuthority() {return {schema_version: GRANTOR_AUTHORITY_SCHEMA, tenant_id: input.tenant_id,
      subject_ref_sha256: asset, grantor_kind: 'restaurant_owner', grantor_principal_sha256: principal,
      grantor_identity_digest: sha256('synthetic-grantor'), authority_version: 1, status: control.grantorStatus};}
  };
  function open(overrides = {}) {
    const service = createImagePreviewService({filename: f.filename, originalRoot: f.root,
      intakeStore: h.db, intakeService: h.service, rights, clock: () => control.now, ...overrides});
    t.after(() => service.close()); return service;
  }
  return {...f, ...prepared, assessment, input, control, rights, open};
}
