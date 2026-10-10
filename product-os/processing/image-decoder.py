"""Private stdin/stdout adapter. No paths, network, writes or bespoke image parser."""
import io
import json
import sys
import warnings
from PIL import Image, ImageFile, __version__

MAX_BYTES = 2 * 1024 * 1024
MAX_PIXELS = 4_000_000
Image.MAX_IMAGE_PIXELS = MAX_PIXELS
ImageFile.LOAD_TRUNCATED_IMAGES = False
warnings.simplefilter('error')


def assess(data):
    result = {'decoder': 'Pillow', 'decoder_version': __version__,
              'detected_format': None, 'width': None, 'height': None,
              'outcome': 'MALFORMED', 'code': 'invalid_image'}
    if len(data) > MAX_BYTES:
        return dict(result, outcome='LIMIT_EXCEEDED', code='input_bytes')
    if not data:
        return dict(result, code='empty_input')
    try:
        # Restrict plugin loading; never dispatch arbitrary formats such as EPS/PDF.
        with Image.open(io.BytesIO(data), formats=['JPEG', 'PNG', 'GIF', 'TIFF', 'WEBP', 'BMP', 'ICO']) as im:
            result.update(detected_format=im.format, width=im.width, height=im.height)
            if im.format not in ('JPEG', 'PNG'):
                return dict(result, outcome='UNSUPPORTED', code='detected_format')
            if im.width * im.height > MAX_PIXELS:
                return dict(result, outcome='LIMIT_EXCEEDED', code='pixel_count')
            if getattr(im, 'n_frames', 1) != 1 or getattr(im, 'is_animated', False) or im.get_format_mimetype() == 'image/apng':
                return dict(result, outcome='UNSUPPORTED', code='animated_or_multipage')
            im.verify()
        # verify() is not decoding. Reopen and force all pixels to be loaded.
        with Image.open(io.BytesIO(data), formats=['JPEG', 'PNG']) as im:
            im.load()
            if im.size != (result['width'], result['height']) or im.format != result['detected_format']:
                return dict(result, code='decoder_inconsistent')
        return dict(result, outcome='DECODED', code=None)
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        return dict(result, outcome='LIMIT_EXCEEDED', code='pixel_count')
    except (OSError, ValueError, SyntaxError, Warning):
        return result

if __name__ == '__main__':
    print(json.dumps(assess(sys.stdin.buffer.read(MAX_BYTES + 1)), sort_keys=True))
