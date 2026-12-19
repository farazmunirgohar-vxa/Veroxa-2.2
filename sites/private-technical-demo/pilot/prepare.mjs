// Offline adapter exercise for the fictional pilot. No transport or key comes from a request.
import { createHash } from 'node:crypto';
import { createOpenAIDraftProvider } from '../../../product-os/ai/openai-draft-provider.mjs';

const mode = 'Simulated AI · local draft';
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');

function simulatedResponse({body}) {
  const {binding, facts} = JSON.parse(body.input[0].content[0].text);
  const [name, identity, voice] = facts.map(f => f.text);
  const caption = /friendly|casual|warm|welcoming/i.test(voice)
    ? `Welcome to ${name}. ${identity}` : `${name} — ${identity}`;
  const output = {binding, draft: caption, claimIds: facts.map(f => f.claimId)};
  return {status:'completed',error:null,output:[{type:'message',role:'assistant',status:'completed',
    content:[{type:'output_text',text:JSON.stringify(output)}]}]};
}

export async function prepareDraft({profile, photo, revision}) {
  if (profile?.confirmed !== true || !photo || !/^[a-f0-9]{64}$/.test(photo.sha256))
    throw Error('A confirmed fictional profile and a photo are required.');
  // A synthetic attestation exercises the contract only. It confers no production authority.
  const facts = ['name','identity','voice'].map(key => ({claimId:'fixture.'+key, text:profile[key],
    authority:'APPROVED',approvalRef:'fictional.confirmation.'+revision}));
  const sourceDigest = digest([facts,photo.sha256,revision]);
  const provider = createOpenAIDraftProvider({model:'synthetic-pilot',transport:simulatedResponse});
  const result = await provider.draft({schema:'VEROXA_DRAFT_REQUEST/v1',tenantId:'local.fixture',
    requestId:'preview.'+revision,inputRevision:revision,facts,brief:'Draft a private restaurant caption.',
    provenance:{sourceId:'local.restaurant',sourceRevision:revision,sourceDigest}});
  if (result.status !== 'DRAFT' || !result.requiresReview || result.trust !== 'UNTRUSTED' ||
      result.binding?.provenance.sourceDigest !== sourceDigest) throw Error('Draft preparation was held.');
  return {caption:result.draft,altText:'Photo provided by '+profile.name,mode};
}
