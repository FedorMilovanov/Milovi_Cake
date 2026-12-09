"""Shared root-level development-lab boundary for production contracts.

Only the repository-root lab/ is development-only. A production route containing
a nested directory called lab remains subject to every existing runtime check.
Promoting a prototype means moving its approved implementation into a public
route and passing the unchanged production contracts.
"""
from pathlib import PurePath

LAB_ROOT = 'lab'


def is_lab_source(relative: PurePath) -> bool:
    parts = relative.parts
    return bool(parts) and parts[0] == LAB_ROOT
