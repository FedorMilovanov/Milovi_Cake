"""Resolve document-relative internal links for the source audit."""
from __future__ import annotations

from posixpath import normpath
from urllib.parse import unquote, urljoin, urlsplit


def internal_link_path(page_rel: str, href: str) -> str | None:
    """Return a site-root-relative path, or None for non-file references."""
    parsed = urlsplit(href)
    if parsed.scheme or parsed.netloc or not parsed.path:
        return None
    path = unquote(urlsplit(urljoin('/' + page_rel, href)).path)
    clean = normpath('/' + path.lstrip('/')).lstrip('/')
    return clean or None
