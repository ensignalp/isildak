#!/usr/bin/env python3
"""Turns `dconf dump <path>` output (relative groups like [/] and [appfolder])
into keyfile-backend groups with full paths. Usage: dconf-to-keyfile.py /org/x/y/ < dump"""
import re, sys
base = sys.argv[1].strip("/")
for line in sys.stdin:
    m = re.match(r"^\[(.*)\]\s*$", line)
    if m:
        sub = m.group(1).strip("/")
        print(f"[{base}/{sub}]" if sub else f"[{base}]")
    else:
        sys.stdout.write(line)
