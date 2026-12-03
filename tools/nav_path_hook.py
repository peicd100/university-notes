"""Accept Windows paths copied from the repository root in MkDocs nav."""

from mkdocs.plugins import event_priority


def _normalize_nav(item, source_uris):
    if isinstance(item, list):
        return [_normalize_nav(child, source_uris) for child in item]
    if isinstance(item, dict):
        return {title: _normalize_nav(child, source_uris) for title, child in item.items()}
    if item in source_uris:
        return item

    path = item.replace("\\", "/")
    if path in source_uris:
        return path

    # MkDocs expects paths relative to docs/, while copied paths may include it.
    relative_path = path.removeprefix("docs/")
    return relative_path if relative_path in source_uris else item


@event_priority(-100)
def on_files(files, /, *, config):
    # Resolve against the collected files after the other file hooks have run.
    if config.nav is not None:
        config.nav = _normalize_nav(config.nav, files.src_uris)
