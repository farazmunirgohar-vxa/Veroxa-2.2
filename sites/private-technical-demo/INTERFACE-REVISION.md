# Interface revision contract

The page displays `Interface revision: sha256:<first 12 hex digits>` near the top. Its native keyboard-operable disclosure contains the complete selectable 64-digit SHA-256, wrapping on narrow screens. The four intake steps are explicitly labeled explanatory; existing buttons remain the actions.

## Exact meaning

The identity is SHA-256 over the UTF-8 bytes of the instantiated `PAGE` template in `worker/index.js`, before replacing `__INTERFACE_SHORT__`, `__INTERFACE_FULL__`, and `__NONCE__`. It includes the actual HTML, CSS, client JavaScript, and interpolated fixture/reader content. Build transforms can change interpolated function text, so direct-source execution and a compiled build can have different interface digests even from the same source commit. It excludes the request nonce and any self-referential digest. The existing Worker SHA-256 helper calculates it when serving the authenticated page; no build generator, manual version bump, storage write, forced refresh, or network check is added.

This is an **interface-template identity**, not a deployment version, Git commit, full backend identity, or proof that a page is the latest release. The full digest binds the exact reviewed built interface to a publication receipt; the short label is for convenient screen comparisons. Backend-only changes can retain the same interface marker. Old pages without this marker cannot be identified from it. Different markers establish different interface templates, not why the older page remained open.

## Future releases

1. Make the intended interface change. The digest updates automatically from the changed template. Never manually edit a displayed digest or call it a live release number.
2. Run the full repository checks, including `ci/interface-revision-tests.mjs`, and retain that exact build. For development-only comparison, obtain the direct-source template identity (not the expected built identity):

   ```sh
   cd sites/private-technical-demo
   node --input-type=module -e "import {PAGE} from './worker/index.js'; import {createHash} from 'node:crypto'; console.log(createHash('sha256').update(PAGE,'utf8').digest('hex'))"
   ```

3. On an ordinary authorized local built-Worker page read, independently verify the short and full marker: restore its two digest placeholders and the script nonce placeholder in the returned HTML, SHA-256 those UTF-8 template bytes, and require equality with the displayed full digest. Record this built identity separately from the direct-source digest, and exercise the relevant synthetic flows. A source-only test is not built-artifact or browser evidence.
4. Freeze source, successful build, full built-interface digest, checks, and the exact publication-gate receipt for independent review. The repository's exact-artifact gate remains mandatory. Packaging that rebuilds invalidates earlier artifact acceptance until its new bytes are tested and reviewed.
5. Only after separate publication authority, verify the same full marker in the actual owner-private page, alongside the native Sites version/source and saved archive receipt. Record all identities separately. A matching interface marker alone does not prove backend/build parity, access settings, or production readiness.

Local semantic assertions cover the disclosure, wrapping rule, authentication, nonce independence, and unchanged reason/history tests. They are not a screen-reader, mobile, visual, or hosted authentication audit.
