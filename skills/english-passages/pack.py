"""Pack the static shard directory into a deterministic offline deployment ZIP."""
import argparse
from pathlib import Path
import re
from zipfile import ZIP_STORED, ZipFile, ZipInfo

SHARD = re.compile(r'(?:r\d{4}|p\d{3}|manifest)\.json\.gz\Z')


def pack(source, destination):
    files = [file for file in sorted(source.iterdir()) if file.name == 'ATTRIBUTION.txt' or SHARD.fullmatch(file.name)]
    if not files or not any(file.name == 'manifest.json.gz' for file in files):
        raise ValueError('Missing passage manifest')
    destination.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(destination, mode='x', compression=ZIP_STORED) as output:
        for file in files:
            entry = ZipInfo(file.name, date_time=(1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            output.writestr(entry, file.read_bytes())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    pack(args.source, args.destination)
