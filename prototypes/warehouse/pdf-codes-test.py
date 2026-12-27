"""Проверка двух PDF, выгруженных из Android. Нужны pdftoppm, Pillow и zxing-cpp."""
from collections import Counter
from pathlib import Path
import subprocess
import sys
import tempfile

from PIL import Image
import zxingcpp


def verify(filename, values):
    expected = Counter((fmt, v) for v in values for fmt in ("Code 93", "QR Code"))
    issues = []
    with tempfile.TemporaryDirectory() as folder:
        prefix = Path(folder) / "print"
        for dpi in (150, 180, 203, 240, 300, 360, 600):
            subprocess.run(
                ["pdftoppm", "-r", str(dpi), "-singlefile", "-H", str(dpi * 5),
                 "-png", str(filename), str(prefix)], check=True
            )
            with Image.open(prefix.with_suffix(".png")) as page:
                codes = Counter((str(k.format), k.text) for k in zxingcpp.read_barcodes(page))
            print(filename.name, dpi, sorted(codes.elements()), flush=True)
            if codes != expected:
                issues.append((dpi, expected-codes, codes-expected))
    return issues


if __name__ == "__main__":
    audit = Path(sys.argv[1]) / "audit"
    errors = verify(audit / "pfCodesR.pdf", ["4627102211089", "4627102211096"])
    reference = verify(audit / "pfCodesL.pdf", ["2000000000015"])
    print("StoDo Simple (reference, missing/extra)", reference)
    print("HulkStock (missing/extra)", errors)
    if errors:
        raise ValueError(errors)
