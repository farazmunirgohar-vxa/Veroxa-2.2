"""Bounded local Pillow preview adapter: stdin source, stdout length-prefixed JSON + PNG.
No source paths or metadata are copied. This is not an OS resource sandbox.
"""
import io
import json
import struct
import sys
import warnings
from PIL import Image, ImageFile, ImageOps, __version__

MAX_INPUT = 2097152
MAX_OUTPUT = 2097152
MAX_PIXELS = 4000000
Image.MAX_IMAGE_PIXELS = MAX_PIXELS
ImageFile.LOAD_TRUNCATED_IMAGES = False
warnings.simplefilter('error')


def preview(data, edge):
    if __version__ != '12.3.0':
        raise ValueError('decoder_version')
    if not 1 <= edge <= 512 or not data or len(data) > MAX_INPUT:
        raise ValueError('input_limit')
    with Image.open(io.BytesIO(data), formats=['JPEG', 'PNG']) as im:
        fmt, source_size, mode = im.format, im.size, im.mode
        if im.width * im.height > MAX_PIXELS:
            raise ValueError('pixel_limit')
        if getattr(im, 'n_frames', 1) != 1 or getattr(im, 'is_animated', False) or im.get_format_mimetype() == 'image/apng':
            raise ValueError('animation_unsupported')
        # verify() must run directly after open: getexif() can load PNG pixels.
        im.verify()
    with Image.open(io.BytesIO(data), formats=['JPEG', 'PNG']) as im:
        # Pillow may expose 16-bit RGB/RGBA PNGs as 8-bit RGB/RGBA modes.
        # Check the verified PNG's IHDR sample depth rather than guessing from mode.
        if fmt == 'PNG' and (data[8:16] != b'\x00\x00\x00\rIHDR' or data[24] != 8):
            raise ValueError('sample_depth_unsupported')
        # Deliberately no palette, CMYK, 16-bit, float or color-profile conversion.
        if im.mode not in ('L', 'LA', 'RGB', 'RGBA'):
            raise ValueError('color_mode_unsupported')
        if 'transparency' in im.info:
            raise ValueError('transparency_key_unsupported')
        orientation = im.getexif().get(274, 1)
        if type(orientation) is not int or orientation not in range(1, 9):
            raise ValueError('orientation_unsupported')
        im.load()
        oriented = ImageOps.exif_transpose(im)
        width, height = oriented.size
        longest = max(width, height)
        target = (width, height) if longest <= edge else (max(1, width * edge // longest), max(1, height * edge // longest))
        resized = oriented.resize(target, resample=Image.Resampling.LANCZOS) if target != oriented.size else oriented
        # New pixel-only image ensures encoder cannot inherit info/EXIF/text/ICC.
        output = Image.frombytes(resized.mode, resized.size, resized.tobytes())
        blob = io.BytesIO()
        output.save(blob, format='PNG', optimize=False, compress_level=6)
        png = blob.getvalue()
    if len(png) > MAX_OUTPUT:
        raise ValueError('output_limit')
    return {'protocol': 'veroxa-preview/v1', 'decoder': 'Pillow', 'decoder_version': __version__,
            'source_format': fmt, 'source_width': source_size[0], 'source_height': source_size[1],
            'mode': mode, 'orientation': orientation, 'width': target[0], 'height': target[1],
            'byte_length': len(png)}, png


if __name__ == '__main__':
    try:
        metadata, png = preview(sys.stdin.buffer.read(MAX_INPUT + 1), int(sys.argv[1]))
        header = json.dumps(metadata, sort_keys=True, separators=(',', ':')).encode('ascii')
        sys.stdout.buffer.write(struct.pack('>I', len(header)) + header + png)
    except (OSError, ValueError, SyntaxError, RuntimeError, Warning) as error:
        # No source bytes, embedded text, filenames or error exception content emitted.
        sys.stderr.write('preview_rejected\n')
        sys.exit(2)
