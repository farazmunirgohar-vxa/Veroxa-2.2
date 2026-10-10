# Synthetic fixture preview codec boundary

This is a local-only implementation, not a deployed service and not a general upload decoder. The adapter accepts exactly three embedded synthetic byte sequences. It does not promise that synchronous codec work can be interrupted by a timeout.

## Contracts

`IMAGE_FIXTURES` in `synthetic-image-fixtures.mjs` is a frozen array of frozen records with `id`, `label`, `hex`, `media_type`, `width`, `height`, `channels`, `sha256`, and `byte_length`. JPEG channel count denotes its three-component source; decoder output is RGBA. All inputs are generated geometric patterns, contain no customer data, and are at most 256 × 256 and 200,000 bytes. Current entries:

| ID | MIME | Dimensions | Channels | Bytes | SHA-256 |
| --- | --- | --- | --- | --- | --- |
| jpeg8-landscape | image/jpeg | 192 × 96 | 3 | 8876 | 76246833e5d50e70ee313d713b18fcfe937e5c21e03e3c8cb06720db0919144d |
| png8-alpha | image/png | 64 × 48 | 4 | 1441 | f77f8a5eddf6c04b468b70a0635666890c9914026ccfd470d54462ce016248f6 |
| png8-portrait | image/png | 63 × 193 | 3 | 2415 | 16eec6250c1a9fe0c8829a7f63f69f9d8dcb08d770ff875c4734b4a053848588 |

`await decodePreview(Uint8Array, fixture)` returns `{png, width, height, source_width, source_height, source_sha256, rules_sha256, media_type, channels, resize, fixture_id}`. PNG bytes are a Uint8Array. `PREVIEW_RULES_SHA256` is a SHA-256 string (also usable with await). `fixtureBytes(fixture)` converts the public fixture hex, but does not itself authorize decoding.

Before any codec invocation the adapter snapshots bounded input, resolves the ID against its own immutable manifest, compares every security-relevant supplied field against that manifest, compares exact byte length, and computes and checks SHA-256. Caller-supplied hashes cannot expand the allowlist. The same source fingerprint identifies the audit record. No client codec or decoder injection is supported.

Source preflight additionally checks PNG CRCs and only IHDR/IDAT/IEND chunks, RGB/RGBA8, non-interlaced encoding, dimensions, and complete file termination. JPEG preflight permits only canonical JFIF APP0, DQT, baseline SOF0 with three 8-bit components, DHT, one baseline SOS, escaped entropy bytes and EOI. It rejects other APP metadata, comments, alternative frames, unexpected entropy markers and trailing bytes. EXIF/orientation, ICC, animation, palette/grayscale/16-bit PNG, interlacing, CMYK and other formats are outside the manifest and cannot reach codecs.

JPEG decoder options are `useTArray:true`, `formatAsRGBA:true`, `tolerantDecoding:false`, `maxResolutionInMP:0.066`, `maxMemoryUsageInMB:8`. PNG uses `checkCrc:true` (the library's exact option spelling). Returned depth, channels, typed-array length and dimensions are validated. These options complement exact-source admission; they are not a general hostile-input resource sandbox. PNG does not provide a decompressed-memory allocation cap, which is why its known-byte manifest is mandatory before decoding.

## Deterministic transformation

Contain scale = `min(1, 128 / max(source_width, source_height))`. Each destination dimension is `max(1, floor(source_dimension * scale))`. Destination pixel `(x, y)` samples source `(floor(x * source_width / output_width), floor(y * source_height / output_height))`; RGB sources get alpha 255 and RGBA alpha is preserved. No upscaling, orientation correction, colorspace/profile transformation, or aspect-ratio stretching is performed. Integer dimension rounding can slightly change the exact aspect ratio.

Output is encoded afresh from validated RGBA8 pixels without source metadata. The output bound is 131,072 bytes. A separate chunk/CRC pass requires only IHDR, IDAT and IEND, exact output dimensions and RGBA8. An unchanged, already-small PNG may encode to the same bytes: freshness means new pixel encoding, not guaranteed byte inequality. Source and rules SHA-256 are receipts, not authenticated signatures.

## Dependency provenance

Exact direct dependencies are locked in package.json and package-lock.json:

- jpeg-js 0.4.4, official tarball https://registry.npmjs.org/jpeg-js/-/jpeg-js-0.4.4.tgz, integrity `sha512-WZzeDOEtTOBK4Mdsar0IqEU5sMr3vSV2RqkAIzUEV2BHnUfKGyswWFPFwK5EeDo93K3FohSHbLAjj0s1Wzd+dg==`.
- fast-png 8.0.0, official tarball https://registry.npmjs.org/fast-png/-/fast-png-8.0.0.tgz, integrity `sha512-gCysNasJ8KEMgfdYIKd/wTDo6ENK1PWT0RJO7O+0pgmuHPw2O6tA1WvdxFRJoLf9V8yFYpG0FA1YgI8X97OhJA==`.

Versions and integrity values were obtained from the official npm registry, locked and checked by npm installation using the official Sites installer. Both official tarballs were also downloaded and independently SHA-512 hashed, matching these integrity values. Both are pure-JavaScript codecs. fast-png identifies Zakodium as maintainer; jpeg-js 0.4.4 is the current published version but its age does not support a claim of recent active maintenance. No claims of absence of vulnerabilities or production-upload readiness are made. Authoritative API references: https://github.com/jpeg-js/jpeg-js and https://github.com/image-js/fast-png .

## Verification

Run `node ci/synthetic-codec-tests.mjs`. It checks exact manifests and lockfile integrity, unknown/modified source rejection before codec calls (using an instrumented local module copy, never production injection), excluded format contracts, JPEG and alpha PNG, no-upscale and portrait floor geometry, full output pixel equality with the explicit nearest-neighbor rule, deterministic output, CRC, metadata-free chunk list, and source/rules receipts. Local PNGs were also inspected visually: the synthetic diagonal patterns and transparent alpha ramp rendered correctly. These checks do not establish broad image format support, safety for arbitrary uploads, or timing cancellation.
